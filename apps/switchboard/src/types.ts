import type { ResolvedPlugin } from "@powerhousedao/host-core";
import type {
  IInspector,
  IndexHostPolicy,
  InProcessReactorClientModule,
  IReactorClient,
  JwtHandler,
  ModelManifestEntry,
  SyncRefusalHandler,
  UnsupportedStoredDocuments,
} from "@powerhousedao/reactor";
import type {
  AttachmentReferenceProjectionCapability,
  HostValidationMode,
  IndexRoutesConfig,
} from "@powerhousedao/reactor-api";
import type { IErasureService } from "@powerhousedao/reactor-privacy";
import type { PrivacyOptions } from "./privacy.mjs";
import type { WorkflowTriggersCapability } from "./workflow-runtime.mjs";
export type { WorkflowTriggersCapability };
import type { IAttachmentService } from "@powerhousedao/reactor-attachments";
import type { IRenown } from "@renown/sdk";
import type { DriveInput } from "@powerhousedao/shared/document-drive";
import type { ISigner } from "@powerhousedao/shared/document-model";
import type { ILogger } from "document-model";

/**
 * Drive container document type chosen for the boot-time default drive. The
 * legacy `powerhouse/document-drive` keeps the existing behavior; the newer
 * `powerhouse/reactor-drive` is wired through `ensureDrive` and
 * uses the relationship-based child graph.
 */
export type SwitchboardDriveDocumentType =
  | "powerhouse/document-drive"
  | "powerhouse/reactor-drive";

/** A {@link DriveInput} extended with the optional drive-container type. */
export type SwitchboardDriveInput = DriveInput & {
  documentType?: SwitchboardDriveDocumentType;
};

export type StorageOptions = {
  type: "filesystem" | "memory" | "postgres" | "browser";
  filesystemPath?: string;
  postgresUrl?: string;
};

export type IdentityOptions = {
  /** Path to the keypair file. Defaults to ~/.ph/keypair.json */
  keypairPath?: string;
  /**
   * No longer read (warned): the switchboard signs as its instance key only
   * and reads no Renown login file.
   */
  storagePath?: string;
  /**
   * If true, won't start without an existing keypair.
   * Use this to ensure the switchboard only runs with an authenticated identity.
   */
  requireExisting?: boolean;

  /** Base url of the Renown instance to use */
  baseUrl?: string;
};

/**
 * The options view of a switchboard's config and deps: what plugins'
 * `transformServerOptions` hook receives. `startSwitchboard` takes the
 * config (`@powerhousedao/switchboard/config`) and {@link SwitchboardDeps}.
 */
export type StartServerOptions = {
  /**
   * Pre-built ReactorClientModule (typically from
   * `@powerhousedao/reactor#ReactorClientBuilder.buildModule`). When set, the
   * switchboard reuses the caller's reactor instead of building its own,
   * and the caller owns the reactor's lifecycle. The API, GraphQL manager,
   * MCP, attachments, package management subgraph, and registry HTTP loader
   * are still configured around it.
   *
   * Lifecycle contract: switchboard does NOT wire itself into the caller's
   * reactor shutdown. Callers must invoke `shutdown()` on the returned
   * `SwitchboardReactor` from their own teardown (and SIGINT handlers) to
   * drain `/graphql`, MCP, attachments, etc. Killing the caller's reactor
   * alone will not release these resources.
   *
   * Setup contract: the reactor must have switchboard's expected wiring
   * already applied — channel scheme, document models, signal handlers,
   * etc. Use `applySwitchboardReactorDefaults` from this module to apply
   * the same defaults switchboard uses internally; opt out of individual
   * pieces as needed.
   */
  reactor?: InProcessReactorClientModule;
  /**
   * Route uncaught exceptions, and unhandled rejections nothing else listens
   * for, through the reactor's SIGTERM shutdown, so PGlite stores are flushed
   * before the process exits with code 1. Installed once the switchboard's own reactor is built;
   * ignored when `reactor` is passed. For process entry points only, since
   * it adds process-wide listeners.
   */
  fatalErrorShutdown?: boolean;
  /**
   * Install the owned reactor's SIGINT/SIGTERM handlers (default true).
   * False when a supervisor owns the process exit (a `ph run` compound
   * member): the reactor then stops only through `shutdown()`. Ignored with
   * a caller-provided `reactor`.
   */
  signalHandlers?: boolean;
  /**
   * `/ready` waits for this too: drives the caller seeds after the server
   * starts. A rejection leaves the server not ready.
   */
  readyAfter?: Promise<unknown>;
  /**
   * Registry URL for the HttpPackageLoader. Enables `PackagesSubgraph`
   * (install/uninstall mutations) plus dynamic package resolution.
   * Falls back to PH_REGISTRY_URL env, then `packageRegistryUrl` in the
   * powerhouse config file.
   */
  registryUrl?: string;
  configFile?: string;
  /**
   * 0 binds a port the OS picks, reported on the result's `port`: the only
   * race-free choice when several instances start at once. A taken non-zero
   * port falls back to the next free one, which another process can still
   * claim between the probe and the bind.
   */
  port?: number;
  /**
   * If true, fail immediately when the requested port is in use instead of
   * falling back to the next free port. Matches the semantics of Vite's
   * `--strictPort` flag that flows through the `ph dev` command.
   */
  strictPort?: boolean;
  dev?: boolean;
  dbPath?: string;
  drive?: SwitchboardDriveInput;
  packages?: string[];
  /**
   * Packages loaded for their document models alone (`packages.modelsOnly`):
   * no subgraphs, processors or pieces. Loaded whether `packages` names them
   * or not.
   */
  modelsOnlyPackages?: string[];
  /** Drive URLs (`<host>/d/<drive>`) to sync once the server is up. */
  remoteDrives?: string[];
  /**
   * The bearer outgoing sync presents to a peer (`--remote-drive`,
   * `addRemoteDrive`, `publishDrive`): its channels and the drive-info read.
   * Default: with `sync.session: data-folder`, the app's founding key under
   * the credential a person approved for it (anonymous until then); else the
   * switchboard's Renown user, `renown.getBearerToken({ expiresIn: 10, aud:
   * url })`, undefined (anonymous) with no user signed in, which a switchboard
   * never has, so anonymous. A launcher that syncs on someone's behalf may
   * pass its own. With a caller-provided `reactor`, whose channels the caller
   * built, it signs the drive-info read only, and `sync.session` is refused.
   */
  syncJwtHandler?: JwtHandler;
  /** Told when a peer refuses outgoing sync (HTTP 401 or 403). Default: a
   * warning per remote URL, then debug while the refusal repeats. */
  syncRefusalHandler?: SyncRefusalHandler;
  https?:
    | {
        keyPath: string;
        certPath: string;
      }
    | boolean
    | undefined;
  /**
   * The instance key: it signs the host's own work, as the instance and no
   * user (`PH_RENOWN_PRIVATE_KEY` overrides its file).
   */
  identity?: IdentityOptions;
  /** Base URL for the attachment service; defaults to `PH_SWITCHBOARD_PUBLIC_URL` then `http(s)://localhost:${port}`. */
  attachmentServiceUrl?: string;
  /** Mount the MCP server at `/mcp`. On by default; `false` wins over
   * MCP_ENABLED, which can turn it off but never on. */
  mcp?: boolean;
  /** The declared plugin composition to boot with: the resolved host.js
   * runner.plugins entries, supplied by the uniform-runners switchboard
   * runner (R2 step 2) or a test. A plugin's presence is the switch. Omitted:
   * the default composition boots, the subsystems MCP_ENABLED and
   * PH_WORKFLOWS_ENABLED turn on. Resolved plugins, not
   * specifiers — resolution happens at the runner against the PROJECT
   * dependency tree. */
  pluginComposition?: ResolvedPlugin[];
  /** Mount the read-only inspection subgraph at `/graphql/inspection`. On by
   * default; `false` wins over INSPECTION_ENABLED, which can turn it off. */
  inspection?: boolean;
  /** Open each PGlite store (reactor-storage, read-storage) in its own worker
   * thread. Wins either way over PH_PGLITE_WORKERS; unset, the env var
   * decides, then PGLITE_WORKERS_DEFAULT. */
  pgliteWorkers?: boolean;
  /** Powerhouse workflows: the runtime, its subgraph, its webhooks and its
   * document models. Wins over PH_WORKFLOWS_ENABLED. */
  workflows?: {
    enabled?: boolean;
    /** OAuth2 apps the publisher owns (`oauth_app` on a connection): per app,
     * the provider's client files by kind. Wins over the config file's
     * `workflows.oauthApps`; relative paths there are from the config file.
     * `relay` is a token broker for the app's web client, used for a web
     * sign-in when this host has no web client file: the provider needs only
     * the broker's one redirect URI, and the secret stays with the broker. */
    oauthApps?: {
      id: string;
      clients: { desktop?: string; web?: string };
      relay?: { clientId: string; redirectUri: string; tokenUrl: string };
    }[];
  };
  /** The GDPR add-on; off unless this or PH_PRIVACY_ENABLED turns it on. */
  privacy?: PrivacyOptions;
  processorConfig?: Map<string, unknown>;
  disableLocalPackages?: boolean;
  enableDocumentModelSubgraphs?: boolean;
  /**
   * When true, enables dynamic loading of document models from the registry
   * when an unknown document type is encountered during sync.
   * Disabled by default — enable with DYNAMIC_MODEL_LOADING=true env var.
   */
  dynamicModelLoading?: boolean;
  /**
   * @experimental What the API does with a package model host validation
   * reports a finding for: `log` (the default) serves it, `refuse` leaves it
   * out of the served schema. Env: PH_HOST_VALIDATION.
   */
  hostValidation?: HostValidationMode;
  logger?: ILogger;
  /**
   * When true, on startup any local PGLite data dirs whose `PG_VERSION` is
   * older than the bundled PGLite are migrated to the current version
   * (backup → dump → restore) before the server boots. When false, the
   * server logs a warning and runs against the legacy data using the
   * matching legacy PGLite module.
   *
   * Triggered by the `--migrate-pglite` CLI flag or `PH_MIGRATE_PGLITE=true`.
   */
  migratePglite?: boolean;
  /**
   * Force a specific PGLite-embedded PG major (16 or 17) on startup.
   *
   * **Destructive**: any existing local PGLite data dirs are wiped before
   * the chosen PGLite re-`initdb`'s them at the requested version. Postgres
   * URLs are unaffected. Takes precedence over `migratePglite`.
   *
   * Triggered by `PH_FORCE_PG_VERSION=16|17`.
   */
  forcePgVersion?: 16 | 17;
  /**
   * Executor worker pool: `numWorkers > 0` runs jobs in N worker threads;
   * `"auto"` sizes the pool from the machine's available cores; 0 or unset
   * keeps the in-process executor (the default). Unset fields fall back to
   * the REACTOR_WORKERS / REACTOR_DB_* env vars. Requires a Postgres reactor
   * database; incompatible with `dev` mode (Vite-loaded models cannot cross
   * a thread boundary).
   */
  workerPool?: {
    numWorkers?: number | "auto";
    dbPoolSizePerWorker?: number;
    acquireTimeoutMs?: number;
  };
  /**
   * Projection worker: `enabled` runs the built-in document-view /
   * document-indexer read models in one worker thread, off the host event
   * loop; unset keeps them in-process (the default). Unset fields fall back
   * to the REACTOR_PROJECTION_WORKER / REACTOR_DB_POOL_SIZE_PROJECTION env
   * vars. Requires a Postgres reactor database and worker-importable
   * document-model sources (switchboard resolves them itself); incompatible
   * with `dev` mode (Vite-loaded models cannot cross a thread boundary).
   */
  projectionWorker?: {
    enabled?: boolean;
    dbPoolSize?: number;
  };
  /**
   * Stored documents at protocol versions this build does not run: "refuse"
   * (the default) fails the boot with a StoredDocumentsRefusedError;
   * "read-only" starts with a warning and keeps those documents read-only.
   * Unset falls back to the REACTOR_UNSUPPORTED_STORED_DOCUMENTS env var.
   * Ignored when `reactor` is passed.
   */
  unsupportedStoredDocuments?: UnsupportedStoredDocuments;
};

/** What a switchboard is started with that is not a setting. */
export type SwitchboardDeps = {
  /** Policy services for the routes approved by the host's indexes configuration. */
  indexAccess?: Pick<
    IndexRoutesConfig,
    "admit" | "authorize" | "authorizationRevision" | "resolvePolicy"
  >;
  /** Storage and visibility policy when Switchboard creates the reactor. */
  indexPolicy?: IndexHostPolicy;
  logger?: ILogger;
  /** See {@link StartServerOptions.reactor}. */
  reactor?: InProcessReactorClientModule;
  /** See {@link StartServerOptions.pluginComposition}. */
  pluginComposition?: ResolvedPlugin[];
  /** Receives failures in background work; Sentry by default. */
  reportError?: (error: unknown) => void;
  /** See {@link StartServerOptions.fatalErrorShutdown}. */
  fatalErrorShutdown?: boolean;
  /** See {@link StartServerOptions.signalHandlers}. */
  signalHandlers?: boolean;
  /** See {@link StartServerOptions.readyAfter}. */
  readyAfter?: Promise<unknown>;
  /** The privacy add-on's signer, for a caller-provided reactor. */
  privacySigner?: ISigner;
  /** See {@link StartServerOptions.syncJwtHandler}. */
  syncJwtHandler?: JwtHandler;
  /** See {@link StartServerOptions.syncRefusalHandler}. */
  syncRefusalHandler?: SyncRefusalHandler;
};

export type SwitchboardReactor = {
  defaultDriveUrl: string | undefined;
  reactor: IReactorClient;
  /** Switchboard-backed remote attachment service over its own `/attachments/*` API, for downstream consumers.
   * Undefined when the attachments plugin is absent from the composition
   * (a declared one that leaves it out — presence is activation, rewire
   * R2.3; the default composition always has it). */
  attachmentService: IAttachmentService | undefined;
  /** Whether the authoritative attachment-reference projection is active. */
  attachmentReferenceProjection: AttachmentReferenceProjectionCapability;
  /** Whether the workflow runtime's operation intake is indexing. Undefined
   * when workflows are off; unavailable means no document trigger fires. */
  workflowTriggers?: WorkflowTriggersCapability;
  /** Whether workflows are on, after the option and PH_WORKFLOWS_ENABLED. */
  workflowsEnabled: boolean;
  /** The boot list of importable models workers and workflow pieces load; empty when none are resolved. */
  modelManifest(): ModelManifestEntry[];
  /** Present when the privacy add-on runs: its erasure service. */
  privacy?: { erasure: IErasureService };
  /** Whether `/mcp` is mounted, after the option and MCP_ENABLED. */
  mcpEnabled: boolean;
  /** Whether `/graphql/inspection` is mounted, after the option and INSPECTION_ENABLED. */
  inspectionEnabled: boolean;
  /** The reactor's inspector, as the host reads it (processors, catch-up); undefined without inspection. */
  inspector: IInspector | undefined;
  /** The Renown instance if identity was initialized */
  renown: IRenown | null;
  /**
   * Port the HTTP server actually bound to: the OS-picked one when 0 was
   * requested, the next free one when the requested port was in use.
   */
  port: number;
  /**
   * Idempotent. Owned reactor: runs the reactor module's memoized
   * `shutdown()` (kill, shutdown hooks incl. the api drain, database).
   * Caller-provided reactor: drains the api only (HTTP server, GraphQL
   * manager, attachments, MCP, read-model DB); the caller owns the reactor
   * and must call this from its own teardown.
   */
  shutdown: () => Promise<void>;
};
