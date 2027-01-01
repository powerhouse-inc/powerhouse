import { offerSelectorWorkers } from "./selector-worker-client.js";
import {
  watchWorkerConnection,
  watchWorkerOwner,
} from "./worker-connection.js";
import {
  DocumentModelRegistry,
  DocumentModelResolver,
  featureFlagFingerprint,
  ReactorEventTypes,
  type IDocumentModelLoader,
  type ModelLoadedEvent,
  type ModelIndexPackage,
  type ReactorFeatureFlags,
  type UnsupportedStoredDocuments,
} from "@powerhousedao/reactor";
import {
  handleSyncRefusal,
  setPGliteDB,
  type WorkerReactorClientModule,
} from "@powerhousedao/reactor-browser";
import {
  connectReactorClient,
  createInspectorProxy,
  createPortTransport,
  createReactorEventBusProxy,
  createRelationalPgliteProxy,
  createWorkerAdminClient,
  MessageRouter,
  postReactorIdentity,
  RPC_PROTOCOL_VERSION,
  REPLACED_WORKER_RELOAD_REASON,
  SIGNING_IDENTITY_NEEDED_EVENT,
  SYNC_REFUSED_EVENT,
  SyncManagerProxy,
  trackWorkerTab,
  type ReactorSessionIdentity,
  type VersionFingerprint,
  type WorkerPackageSource,
} from "@powerhousedao/reactor-browser/rpc";
import type {
  DocumentModelModule,
  SignaturePolicy,
  UpgradeManifest,
} from "@powerhousedao/shared/document-model";
import type { IRenown, User } from "@renown/sdk";
import { setWorkerConnectionStatus } from "./connection-state.js";
import {
  adoptWorkerGen,
  readWorkerGen,
  workerNameForGen,
} from "./reactor-worker-name.js";
import { getGitSha, getVersion } from "./utils/build-info.js";
import type { RenownTrustEndpoints } from "./utils/renown-trust.js";

export type WorkerReactorClientArgs = {
  namespace: string;
  relationalNamespace: string;
  cdnUrl: string;
  packageSpecs: string[];
  /** Absolute-URL shared-deps import map (from the production vendor); the
   *  worker rewrites package sources to these URLs and blob-imports them. */
  sharedImports?: Record<string, string>;
  /** Loads the workflow package's document models. */
  workflowsEnabled?: boolean;
  /** Chain the worker's bearer tokens are scoped to; matches the main thread's Renown instance. */
  renownChainId?: number;
  /** Enforcement flags for the worker's reactor; it has no runtime config to read them from. */
  featureFlags: Partial<ReactorFeatureFlags>;
  /** The resolved multiReactor flag; the worker has no runtime config either. */
  multiReactor: boolean;
  /** Keep the stores in memory, not IndexedDB. */
  storeInMemory?: boolean;
  /** What the worker's client creates new documents as. */
  createSignaturePolicy?: SignaturePolicy;
  /** Whether the worker boots over stored documents this build does not run. */
  unsupportedStoredDocuments?: UnsupportedStoredDocuments;
  /** Where the worker's trust policy verifies signers under authEnforcement. */
  renownEndpoints?: RenownTrustEndpoints;
  /** The app's own backend: only its sync refusals open the full-page gate. */
  ownBackend?: string;
  documentModelModules: DocumentModelModule[];
  indexPackages?: readonly ModelIndexPackage[];
  upgradeManifests: UpgradeManifest<readonly number[]>[];
  documentModelLoader: IDocumentModelLoader;
  renown: IRenown;
  /**
   * Asked when the worker would sign with nobody signed in: may sign someone
   * in (hosted Connect's browser pseudonym). The tab answers with its identity.
   */
  ensureUser?: () => Promise<void>;
  /** The worker gen in localStorage is already updated when this runs. */
  onReload: (reason: string) => void;
  /** Prebuilt bundle URL; absent only for the monorepo app, where Vite bundles the worker from source. */
  workerUrl?: string;
  /** The bundle's `sourceDigest`; a rebuilt bundle at the same URL then forces a fresh worker. */
  workerDigest?: string;
  /**
   * URL-addressed packages the worker loads at boot: local project models
   * the registry cannot serve. See resolveLocalPackageSources.
   */
  packageSources?: WorkerPackageSource[];
};

export type WorkerReactorClient = {
  reactorClientModule: WorkerReactorClientModule;
  syncManagerProxy: SyncManagerProxy;
  dispose: () => void;
};

/** The hello fingerprint; a running worker with a different one retires. */
export function buildWorkerVersion(
  args: WorkerReactorClientArgs,
): VersionFingerprint {
  const gitSha = getGitSha();
  const buildId = gitSha !== "unknown" ? gitSha : getVersion();
  return {
    appBuildId: args.workerDigest
      ? `${buildId}+w.${args.workerDigest}`
      : buildId,
    rpcProtocolVersion: RPC_PROTOCOL_VERSION,
    models: args.documentModelModules.map((m) => ({
      id: m.documentModel.global.id,
      version: m.version ?? 1,
    })),
    featureFlags: featureFlagFingerprint({
      ...args.featureFlags,
      multiReactor: args.multiReactor,
      storeInMemory: args.storeInMemory,
    }),
  };
}

/** What the worker's build reads; flags arrive here because it has no config. */
export function buildWorkerConstruct(args: WorkerReactorClientArgs) {
  return {
    namespace: args.namespace,
    relationalNamespace: args.relationalNamespace,
    cdnUrl: args.cdnUrl,
    packageSpecs: args.packageSpecs,
    sharedImports: args.sharedImports,
    workflowsEnabled: args.workflowsEnabled,
    renownChainId: args.renownChainId,
    featureFlags: args.featureFlags,
    multiReactor: args.multiReactor,
    storeInMemory: args.storeInMemory,
    createSignaturePolicy: args.createSignaturePolicy,
    unsupportedStoredDocuments: args.unsupportedStoredDocuments,
    renownEndpoints: args.renownEndpoints,
    packageSources: args.packageSources,
  };
}

/** The identity the worker signs as, with the credential its bearers carry. */
export function toReactorIdentity(
  user: User | undefined,
): ReactorSessionIdentity | null {
  if (!user) {
    return null;
  }
  return {
    address: user.address,
    chainId: user.chainId,
    networkId: user.networkId,
    ...(user.credential ? { credential: user.credential } : {}),
  };
}

export function createWorkerReactorClientModule(
  args: WorkerReactorClientArgs,
): WorkerReactorClient {
  let disposed = false;
  const workerUrl = args.workerUrl
    ? new URL(args.workerUrl)
    : new URL("./reactor.worker.js", import.meta.url);
  const workerGen = readWorkerGen(args.namespace);
  const workerName = workerNameForGen(args.namespace, workerGen);
  console.info(
    `[reactor-worker] constructing SharedWorker ${workerName} from ${workerUrl.href}`,
  );
  const router = new MessageRouter();
  const worker = new SharedWorker(workerUrl, {
    name: workerName,
    type: "module",
  });
  worker.addEventListener("error", (event) => {
    console.error(
      `[reactor-worker] SharedWorker failed to load from ${workerUrl.href}`,
      event.message || event,
    );
    // A load failure never pongs; report it now instead of making the user
    // wait out the ping deadline for a generic "stopped responding".
    router.setReachable(false);
    setWorkerConnectionStatus("failed");
  });
  worker.port.onmessageerror = (event) => {
    router.setReachable(false);
    console.error(
      "[reactor-worker] port message could not be deserialized",
      event,
    );
  };
  const transport = createPortTransport(worker.port);
  router.attach(transport);

  const documentModelRegistry = new DocumentModelRegistry();
  for (const kind of ["selector-refused", "selector-approved"] as const) {
    router.on(kind, ({ artifactDigest }) => {
      if (
        typeof artifactDigest !== "string" ||
        !/^sha256:[a-f0-9]{64}$/.test(artifactDigest)
      )
        return;
      if (kind === "selector-refused")
        documentModelRegistry.recordSelectorRefusal(artifactDigest);
      else documentModelRegistry.recordSelectorApproval(artifactDigest);
    });
  }
  documentModelRegistry.registerIndexPackages(...(args.indexPackages ?? []));
  documentModelRegistry.registerModules(...args.documentModelModules);
  documentModelRegistry.registerUpgradeManifests(...args.upgradeManifests);

  const selectors = offerSelectorWorkers();
  const clientProxy = connectReactorClient(
    router,
    {
      version: buildWorkerVersion(args),
      construct: buildWorkerConstruct(args),
      packages: args.packageSpecs,
      selectorPort: selectors?.port,
    },
    requestReload,
    documentModelRegistry,
  );

  const busProxy = createReactorEventBusProxy(router);
  const syncManagerProxy = new SyncManagerProxy(router, busProxy);

  // Keep the tab registry synced with the worker's on-demand loads.
  const modelResolver = new DocumentModelResolver(
    documentModelRegistry,
    args.documentModelLoader,
  );
  busProxy.subscribe(ReactorEventTypes.MODEL_LOADED, (_type, event) => {
    const { documentType } = event as ModelLoadedEvent;
    void modelResolver.ensureModelLoaded(documentType).catch((error) => {
      console.error(
        `Failed to load model "${documentType}" into tab registry`,
        error,
      );
    });
  });

  // Seed the relational read surface the relational hooks read (SELECT + live, no raw PGlite).
  setPGliteDB({
    db: createRelationalPgliteProxy(router),
    isLoading: false,
    error: null,
  });

  postReactorIdentity(router, toReactorIdentity(args.renown.user));
  const unsubscribeUser = args.renown.on("user", (user) =>
    postReactorIdentity(router, toReactorIdentity(user)),
  );
  // A remote refused one of the worker's sync channels.
  busProxy.subscribe(SYNC_REFUSED_EVENT, (_type, event) => {
    const { url, status, reason } = event as {
      url: string;
      status: 401 | 403;
      reason?: string;
    };
    handleSyncRefusal(
      url,
      { status, ...(reason ? { reason } : {}) },
      args.ownBackend,
    );
  });
  // The answer is the identity, null included, so the worker stops waiting.
  busProxy.subscribe(SIGNING_IDENTITY_NEEDED_EVENT, () => {
    void (args.ensureUser?.() ?? Promise.resolve())
      .catch((error: unknown) =>
        console.warn("Could not sign anyone in for the worker", error),
      )
      .finally(() => {
        if (!disposed)
          postReactorIdentity(router, toReactorIdentity(args.renown.user));
      });
  });

  const reactorClientModule: WorkerReactorClientModule = {
    kind: "worker",
    read: clientProxy.read,
    write: clientProxy.write,
    client: clientProxy,
    adminClient: createWorkerAdminClient(router),
    inspector: createInspectorProxy(router),
    registerPackages: async (sources: WorkerPackageSource[], specs = []) => {
      await router.request((id) => ({
        k: "register-packages",
        id,
        specs,
        sources,
      }));
    },
    unregisterPackages: async (names) => {
      await router.request((id) => ({ k: "unregister-packages", id, names }));
    },
    reactorModule: {
      documentModelRegistry,
      syncModule: { syncManager: syncManagerProxy },
      eventBus: busProxy,
    },
  };

  const connection = watchWorkerConnection(router, transport);
  const stopOwner = watchWorkerOwner(transport, () =>
    requestReload(REPLACED_WORKER_RELOAD_REASON),
  );
  const releaseTab = trackWorkerTab(transport, connection.disconnected);
  worker.port.addEventListener("close", connection.disconnected, {
    once: true,
  });

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    window.removeEventListener("pagehide", onPageHide);
    window.removeEventListener("pageshow", onPageShow);
    unsubscribeUser();
    worker.port.removeEventListener("close", connection.disconnected);
    stopOwner();
    connection.dispose();
    selectors?.close();
    releaseTab();
    // Closing the local MessagePort may not notify a SharedWorker.
    router.detach();
    try {
      transport.post({ k: "disconnect" });
    } finally {
      transport.close();
    }
  };

  let reloadRequested = false;
  function requestReload(reason: string, nextGen?: string) {
    if (disposed) return;
    if (reason === REPLACED_WORKER_RELOAD_REASON) {
      connection.disconnected();
      dispose();
      if (reloadRequested) return;
    }
    if (nextGen) adoptWorkerGen(args.namespace, workerGen, nextGen);
    reloadRequested = true;
    args.onReload(reason);
  }

  // A cached page resumes the same JS heap, hooks and subscriptions.
  function onPageHide(event: PageTransitionEvent) {
    if (!event.persisted) return dispose();
    connection.pause();
  }
  function onPageShow(event: PageTransitionEvent) {
    if (!event.persisted) return;
    connection.resume();
  }
  window.addEventListener("pagehide", onPageHide);
  window.addEventListener("pageshow", onPageShow);

  return { reactorClientModule, syncManagerProxy, dispose };
}
