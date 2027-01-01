// Switchboard composes the workflow runtime from what it holds (the reactor
// module) and what startAPI hands back. The intake is a read model.
import {
  REACTOR_SCHEMA,
  supportsLiveReadModelRegistration,
  type AttachmentRef,
  type DocumentViewDatabase,
  type InProcessReactorClientModule,
  type IReactorClient,
  type IRelationalDb,
  type ModelManifestEntry,
  type ReactorBuilder,
} from "@powerhousedao/reactor";
import {
  AuthorizationPolicy,
  ForbiddenError,
  callerSubject,
  runAsCaller,
  createCanonicalDocumentIdResolver,
  type CanonicalDocumentId,
  type Context,
  type GraphQLManager,
  type IAttachmentAccessService,
  type IAuthorizationService,
  type IPackagePieceSource,
  type PackagePieceEntry,
  type SubgraphClass,
} from "@powerhousedao/reactor-api";
import { parseRef } from "@powerhousedao/reactor-attachments";
import type * as WorkflowEngine from "@powerhousedao/reactor-workflow";
import type {
  AttachmentClientLike,
  AttachmentReadRequest,
  HostIdentity,
  WorkflowCaller,
  WorkflowRuntimeHostDeps,
} from "@powerhousedao/reactor-workflow";
import type {
  IHttpScope,
  IWebhookScope,
  RouteHostSession,
  ScopedRouteHandle,
} from "@powerhousedao/shared/processors";
import type {
  Principal,
  UserActionSigner,
} from "@powerhousedao/shared/document-model";
import {
  isIndexError,
  IndexQueryError,
  indexTransportError,
  indexTransportIssue,
  type ILogger,
} from "document-model";
import type { Kysely } from "kysely";
import {
  callbackUrlOf,
  registerOAuthCallback,
} from "./workflow/oauth-callback.js";
import {
  registerWaitpointRoutes,
  waitpointBaseUrlOf,
} from "./workflow/waitpoint-routes.js";
import type {
  ReactorAccessInfo,
  ReactorIdentity,
} from "./workflow/resolvers.js";
import { triggerFatalShutdown } from "./fatal-shutdown.mjs";
import { createWorkflowRuntimeSubgraph } from "./workflow/subgraph.js";

type WorkflowEngineModule = typeof WorkflowEngine;

/** The npm name the workflow package owns: its HTTP namespace and its models. */
export const WORKFLOW_PACKAGE_NAME = "@powerhousedao/workflow";
export const WORKFLOW_TELEMETRY_SCOPE = "@powerhousedao/reactor-workflow";

/** Whether the operation intake is indexing. Same shape as the attachment
 * reference projection, because it is the same limitation. */
export type WorkflowTriggersCapability =
  | { status: "available" }
  | {
      status: "unavailable";
      reason:
        | "in-process-reactor-module-unavailable"
        | "live-read-model-registration-unsupported"
        | "workflow-singleton-lost";
    };

const SINGLETON_LOST: WorkflowTriggersCapability = {
  status: "unavailable",
  reason: "workflow-singleton-lost",
};

// The package manager reports an unresolvable package and continues; for one
// the host added itself that is a misconfigured switchboard, not a degraded
// one. The manager imports this subpath moments later, so the cache absorbs it.
export async function assertWorkflowPackageLoadable(
  load: () => Promise<unknown> = () =>
    import("@powerhousedao/workflow/document-models"),
): Promise<void> {
  try {
    await load();
  } catch (error) {
    throw new Error(
      `Workflows are enabled but ${WORKFLOW_PACKAGE_NAME} could not be loaded`,
      { cause: error },
    );
  }
}

/**
 * Whether a composition failure was the workflow singleton refusing this
 * process, rather than something that should take the boot down.
 *
 * Matched by NAME: the engine loads lazily, and importing it here for the
 * constructor would defeat that. The fields the engine's error carries are
 * typed optional for the same reason.
 */
export function isWorkflowSingletonConflict(
  error: unknown,
): error is Error & { owner?: string; expiresAt?: string; wouldBe?: string } {
  return (
    error instanceof Error && error.name === "WorkflowSingletonConflictError"
  );
}

/** How often a host refused the singleton at boot tries the claim again: the
 * engine's renewal period. */
export const WORKFLOW_SINGLETON_RETRY_MS = 20_000;

export interface WorkflowSingletonRetry {
  /** Stops retrying; waits for an attempt in flight, and stops what it
   * composed if the host is going away. */
  stop(): Promise<void>;
}

/**
 * Retries the singleton claim for a host that booted without it, and hands
 * the runtime over once a claim succeeds.
 *
 * Without it a rolling deploy whose slots have different owner names ends
 * with nobody running workflows: the new pod is refused while the old one
 * still holds the lease, and nothing retries once the old pod releases it.
 * Only for a host that never composed; one that lost the lease after
 * composing stays without workflows until it restarts.
 */
export function retryWorkflowSingleton(options: {
  compose: () => Promise<ComposedWorkflowRuntime>;
  onComposed: (workflows: ComposedWorkflowRuntime) => Promise<void>;
  logger: ILogger;
  intervalMs?: number;
}): WorkflowSingletonRetry {
  const intervalMs = options.intervalMs ?? WORKFLOW_SINGLETON_RETRY_MS;
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let attempt: Promise<void> | undefined;

  const run = async () => {
    let workflows: ComposedWorkflowRuntime;
    try {
      workflows = await options.compose();
    } catch (error) {
      if (!isWorkflowSingletonConflict(error)) {
        options.logger.error(
          "Composing the workflow runtime after the singleton came free failed: @error",
          error,
        );
      }
      schedule();
      return;
    }
    if (stopped) {
      await workflows.stop();
      return;
    }
    options.logger.info(
      "Claimed the workflow singleton after boot; starting the workflow runtime",
    );
    try {
      await options.onComposed(workflows);
    } catch (error) {
      options.logger.error(
        "Starting the workflow runtime after the singleton came free failed: @error",
        error,
      );
      schedule();
    }
  };

  const schedule = () => {
    if (stopped) return;
    timer = setTimeout(() => {
      timer = undefined;
      attempt = run().finally(() => {
        attempt = undefined;
      });
    }, intervalMs);
    timer.unref();
  };

  schedule();
  return {
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = undefined;
      await attempt?.catch(() => undefined);
    },
  };
}

/**
 * What a host does once its composed runtime has shut down for losing the
 * workflow singleton.
 *
 * Taken over by another claim: that process runs workflows now, so this one
 * stays without them until it restarts. Unrenewable with no takeover seen (a
 * database blip): nothing else runs them, so the process goes down through
 * the fatal shutdown and its supervisor restarts it, which re-claims at boot.
 * A host with no fatal shutdown installed (embedded) stays without workflows
 * and says a restart is needed.
 */
export function workflowSingletonLossHandler(
  logger: ILogger,
  fatal: (kind: string, error: unknown) => boolean = triggerFatalShutdown,
): (loss: WorkflowEngine.WorkflowSingletonLoss) => void {
  return (loss) => {
    if (loss.reason === "taken") {
      logger.error(
        `Another process ("${loss.heldBy ?? "unknown"}") took the workflow ` +
          "singleton. This Switchboard has stopped its workflow runtime " +
          "and runs no workflows until it is restarted; everything else " +
          "serves normally.",
      );
      return;
    }
    const error = new Error(
      "The workflow singleton lease could not be renewed for " +
        `${Math.round(loss.silentMs)}ms; no other process was seen taking it ` +
        "over",
    );
    if (fatal("Workflow singleton lease unrenewable", error)) return;
    logger.error(
      `${error.message}. This Switchboard has stopped its workflow runtime ` +
        "and runs no workflows until it is restarted.",
    );
  };
}

/** The importable models piece workers load: the boot list, and a type's entries. */
export interface ModelManifestSource {
  modelManifest(): ModelManifestEntry[];
  modelEntries(documentType: string): ModelManifestEntry[];
}

export function modelManifestSource(
  builder: Pick<
    ReactorBuilder,
    "getResolvedModelManifest" | "getImportableEntries"
  >,
): ModelManifestSource {
  return {
    modelManifest: () => builder.getResolvedModelManifest() ?? [],
    modelEntries: (documentType) => builder.getImportableEntries(documentType),
  };
}

export interface ComposeWorkflowRuntimeDeps {
  reactorClient: IReactorClient;
  /** The registry this host installs packages from; pieces come from it too.
   * Absent on a host that installs from none, and only the cloud is read. */
  pieceRegistryUrl?: string;
  /** Where the trigger read model registers; absent leaves the intake
   * unavailable rather than quietly dropping every document trigger. */
  clientModule?: InProcessReactorClientModule;
  relationalDb: IRelationalDb;
  /** False when relationalDb outlives the working directory, so the secret
   * store needs PH_WORKFLOWS_SECRETS_MASTER_KEY rather than a generated key. */
  secretsKeyFile?: false;
  attachments: AttachmentClientLike;
  /** Decides a step's attachment reads like the attachment routes do;
   * absent, a step reads none but the files its own run wrote. */
  attachmentAccess?: IAttachmentAccessService;
  webhooks?: IWebhookScope;
  /** The workflow package's HTTP namespace; the OAuth2 callback lives on it.
   * Absent leaves OAuth2 connections unable to sign in. */
  http?: IHttpScope;
  /** The publisher's OAuth2 apps, by id: client file paths per kind, and
   * the relay a web sign-in goes through without a web client file. */
  oauthApps?: {
    id: string;
    clients: { desktop?: string; web?: string };
    relay?: { clientId: string; redirectUri: string; tokenUrl: string };
  }[];
  authorizationService: IAuthorizationService;
  /** Answers a piece's read of a read-model index (`ctx.reactor.query`) in
   * process, as the run's user: the GraphQL manager that serves the same
   * subgraphs over HTTP. Absent, pieces get the method refused by name. */
  indexQueries?: Pick<GraphQLManager, "executeSubgraph">;
  /** The host session a run user's key was, if any (`api.hostSessionOfKey`):
   * such a run acts in that session's scope, which administers nothing. */
  hostSessionOfKey?: HostSessionOfKey;
  /** Where the pieces installed packages ship come from; absent leaves the
   * runtime with none and only published bundles resolvable. */
  pieces?: IPackagePieceSource;
  logger: ILogger;
  /** Absent leaves pieces with no document models in their worker. */
  models?: ModelManifestSource;
  /** The reactor's executor and projection threads, for sizing the piece pool. */
  reactorThreads?: number;
  /** Where run, step, worker and reactor-call spans and metrics go. */
  telemetry?: WorkflowEngine.WorkflowRuntimeHostDeps["telemetry"];
  /** Overridden by the tests; production always loads the real engine. */
  load?: () => Promise<WorkflowEngineModule>;
  /**
   * Whether to claim the workflow singleton before composing (plan agreed
   * decision 3). On by default, and the only honest setting for a real host:
   * two replicas over one run journal fail each other's live runs. A suite
   * that composes several runtimes over separate databases turns it off.
   */
  singletonLease?: boolean;
  /**
   * Where this host's read-model database lives — the Postgres URL, or the
   * absolute PGlite directory. It is the stable half of the default singleton
   * owner name, so a restart of THIS slot re-claims its own lease at once
   * instead of waiting out the 60s TTL for a killed process's claim. Hashed
   * before it is used, so a connection string's credentials go no further.
   */
  storageId?: string;
  /**
   * True when the journal's database is an embedded one no other process can
   * open (PGlite). Nothing can then take the lease, so a renewal that stalls
   * (a busy queue, a blocked event loop) is logged rather than turning
   * workflows off, and a restart takes back the lease a killed process left
   * rather than booting without workflows until it goes stale.
   */
  exclusiveJournal?: boolean;
  /** Called once when the composed runtime has shut down for losing the
   * singleton; see {@link workflowSingletonLossHandler}. */
  onSingletonLost?: (loss: WorkflowEngine.WorkflowSingletonLoss) => void;
}

type WorkflowRuntimeSecrets = WorkflowEngine.WorkflowRuntimeService["secrets"];

export interface ComposedWorkflowRuntime {
  subgraph: SubgraphClass;
  /** Whether document operations reach the runtime at all; unavailable once
   * the singleton is lost. */
  readonly triggers: WorkflowTriggersCapability;
  /** The owner name this host holds the workflow singleton under; undefined
   * when the lease was not taken (a suite that opted out). */
  singletonOwner?: string;
  /** The runtime's secret store, for host secrets its own surface never lists. */
  secrets: WorkflowRuntimeSecrets;
  start(): Promise<void>;
  stop(): Promise<void>;
}

// The engine's own access check, answered as BaseSubgraph answers it: the
// host ACL (an admin passes, another policy fails closed, an unresolvable
// identifier is a denial), then the reactor's read gate as the caller.
function readAssertion(
  authorizationService: IAuthorizationService,
  reactorClient: IReactorClient,
): WorkflowRuntimeHostDeps["assertCanRead"] {
  const resolveCanonical = createCanonicalDocumentIdResolver(reactorClient);
  const hostCanRead = async (identifier: string, ctx: Context) => {
    if (authorizationService.isSupremeAdmin(ctx.user?.address)) return;
    if (
      authorizationService.config.policy !==
      AuthorizationPolicy.DOCUMENT_PERMISSIONS
    ) {
      throw new ForbiddenError();
    }
    let documentId: CanonicalDocumentId;
    try {
      documentId = await resolveCanonical(identifier);
    } catch {
      throw new ForbiddenError();
    }
    const canRead = await authorizationService.canRead(
      documentId,
      ctx.user?.address,
    );
    if (!canRead) throw new ForbiddenError("to read this document");
  };
  return async (identifier: string, caller: WorkflowCaller) => {
    const ctx = caller as Context;
    await hostCanRead(identifier, ctx);
    let served: boolean;
    try {
      served = await reactorClient.isServed(identifier, {
        subject: callerSubject(ctx.user),
      });
    } catch {
      throw new ForbiddenError();
    }
    if (!served) throw new ForbiddenError("to read this document");
  };
}

/** The same, for a design-time call that writes what it names. */
function writeAssertion(
  authorizationService: IAuthorizationService,
  reactorClient: IReactorClient,
): WorkflowRuntimeHostDeps["assertCanWrite"] {
  const resolveCanonical = createCanonicalDocumentIdResolver(reactorClient);
  return async (identifier: string, caller: WorkflowCaller) => {
    const ctx = caller as Context;
    if (authorizationService.isSupremeAdmin(ctx.user?.address)) return;
    if (
      authorizationService.config.policy !==
      AuthorizationPolicy.DOCUMENT_PERMISSIONS
    ) {
      throw new ForbiddenError();
    }
    let documentId: CanonicalDocumentId;
    try {
      documentId = await resolveCanonical(identifier);
    } catch {
      throw new ForbiddenError();
    }
    const canWrite = await authorizationService.canWrite(
      documentId,
      ctx.user?.address,
    );
    if (!canWrite) throw new ForbiddenError("to write this document");
  };
}

/** What the reactor enforces and who it signs as; unknown counts as enforced. */
export function reactorAccessOf(
  clientModule: InProcessReactorClientModule | undefined,
): ReactorAccessInfo {
  const flags = clientModule?.reactorModule?.featureFlags;
  const signer = clientModule?.signer;
  const key = signer?.app?.key;
  const identity: ReactorIdentity | null = key
    ? { address: signer.user?.address ?? null, key }
    : null;
  return {
    authEnforcement: flags ? flags.authEnforcement : true,
    authConditions: flags?.authConditions === true,
    identity,
  };
}

function failedIndexRead(error: unknown) {
  if (error && typeof error === "object") {
    const failure = indexTransportError(
      "errors" in error ? error.errors : [error],
    );
    if (failure) return { data: null, errors: failure.errors };
    if (
      "extensions" in error &&
      error.extensions &&
      typeof error.extensions === "object" &&
      "code" in error.extensions &&
      (error.extensions.code === "UNAUTHENTICATED" ||
        error.extensions.code === "FORBIDDEN")
    ) {
      error = new IndexQueryError("INDEX_DENIED");
    }
  }
  const { message, code, retryable, repair } = isIndexError(error)
    ? new IndexQueryError(error.code, error.repair === "checkOutcome")
    : new IndexQueryError("INDEX_UNAVAILABLE");
  return {
    data: null,
    errors: [{ message, extensions: { code, retryable, repair } }],
  };
}

export function indexQueryFor(
  manager: Pick<GraphQLManager, "executeSubgraph">,
  clientModule: InProcessReactorClientModule | undefined,
  authorization?: Pick<IAuthorizationService, "config" | "isSupremeAdmin">,
  hostSessionOfKey?: HostSessionOfKey,
): NonNullable<WorkflowEngine.WorkflowRuntimeHostDeps["queryIndex"]> {
  const signer = clientModule?.signer;
  const host = signer?.user as Partial<UserActionSigner> | undefined;
  const chainId = host?.chainId ?? 1;
  const networkId = host?.networkId ?? "eip155";
  const denied = () => failedIndexRead(new IndexQueryError("INDEX_DENIED"));
  return async (request, runUser, signal, scope) => {
    if (runUser) {
      if (!runUser.address || runUser.subject.address !== runUser.address)
        return denied();
    } else if (
      !scope?.hostInitiated ||
      reactorAccessOf(clientModule).authEnforcement !== false
    ) {
      return denied();
    }
    const address = runUser ? runUser.address : host?.address;
    const key = runUser ? runUser.subject.key : signer?.app?.key;
    const session = key ? hostSessionOfKey?.(key) : undefined;
    const user: Context["user"] = address
      ? {
          address,
          chainId,
          networkId,
          ...(key !== undefined && { appKey: key }),
          ...(session && { via: "host-session", hostSession: session }),
        }
      : undefined;
    return runAsCaller(
      user,
      async () => {
        if (
          authorization?.config.policy === AuthorizationPolicy.ADMIN_ONLY &&
          (session || !user || !authorization.isSupremeAdmin(user.address))
        ) {
          return denied();
        }
        try {
          signal?.throwIfAborted();
          const result = await manager.executeSubgraph(request.subgraph, {
            query: request.query,
            variables: request.variables,
            user,
            indexRoute: "workflow",
            indexMaxPageSize: scope?.maxPageSize,
            signal,
          });
          signal?.throwIfAborted();
          const errors = result.errors?.map((issue) => {
            const managed = indexTransportIssue(issue);
            if (managed) return managed;
            if (
              typeof issue.message !== "string" ||
              !issue.message ||
              (typeof issue.extensions?.code === "string" &&
                issue.extensions.code.startsWith("INDEX_"))
            ) {
              throw new IndexQueryError("INDEX_UNAVAILABLE");
            }
            return { message: issue.message };
          });
          if (
            result.data == null
              ? !errors?.length
              : typeof result.data !== "object" || Array.isArray(result.data)
          ) {
            throw new IndexQueryError("INDEX_UNAVAILABLE");
          }
          return {
            data: result.data ?? null,
            ...(errors?.length && { errors }),
          };
        } catch (error) {
          return failedIndexRead(
            signal?.aborted ? new IndexQueryError("INDEX_TIMEOUT") : error,
          );
        }
      },
      "workflow index read",
    );
  };
}

/** Resolves the host session a key was, if it was one (`api.hostSessionOfKey`). */
export type HostSessionOfKey = (key: string) => RouteHostSession | undefined;

/** `via` and `hostSession` for a run user whose key was a host session's. */
function runUserSession(
  runUser: { subject: { key?: string } },
  hostSessionOfKey: HostSessionOfKey | undefined,
): { via: "host-session"; hostSession: RouteHostSession } | object {
  const key = runUser.subject.key;
  const hostSession = key ? hostSessionOfKey?.(key) : undefined;
  return hostSession ? { via: "host-session" as const, hostSession } : {};
}

/** Whom a run's created documents also grant: the host, as §8 grants it. */
export function hostPrincipalOf(
  access: ReactorAccessInfo,
): Principal | undefined {
  const identity = access.identity;
  if (!identity) return undefined;
  if (access.authConditions) {
    return { match: { eq: [{ attr: "subject.key" }, { lit: identity.key }] } };
  }
  return identity.address ? { address: identity.address } : undefined;
}

/** Who the host signs as, so a publish it signs makes no run user. */
export function hostIdentityOf(
  access: ReactorAccessInfo,
): HostIdentity | undefined {
  const identity = access.identity;
  if (!identity) return undefined;
  return identity.address
    ? { address: identity.address, key: identity.key }
    : { key: identity.key };
}

const REFERENCE_INDEX_RETRIES = 8;
const REFERENCE_INDEX_RETRY_MS = 250;

/** A step reads an attachment the way the download route serves one: when the
 * run's user may read a document that references it. The candidates are the
 * documents the run was handed; the reference index can trail the operation
 * that fired the trigger, so a denial is retried briefly. A run a host session
 * published decides in that session's scope: no admin's read for it. */
export function attachmentReadPolicy(
  access: IAttachmentAccessService | undefined,
  retryMs = REFERENCE_INDEX_RETRY_MS,
  hostSessionOfKey?: HostSessionOfKey,
): (request: AttachmentReadRequest) => Promise<boolean> {
  return async (request) => {
    try {
      if (parseRef(request.ref as AttachmentRef).version !== 1) return false;
    } catch {
      return false;
    }
    if (!access || request.documentIds.length === 0) return false;
    const runUser = request.runUser;
    const subject = runUser?.subject;
    const caller = {
      ...(subject?.address ? { userAddress: subject.address } : {}),
      ...(subject?.key ? { appKey: subject.key } : {}),
    };
    const session = runUser
      ? {
          address: runUser.address,
          ...runUserSession(runUser, hostSessionOfKey),
        }
      : undefined;
    return runAsCaller(
      session,
      () => readsAttachment(access, request, caller, retryMs),
      "workflow attachment read",
    );
  };
}

async function readsAttachment(
  access: IAttachmentAccessService,
  request: AttachmentReadRequest,
  caller: { userAddress?: string; appKey?: string },
  retryMs: number,
): Promise<boolean> {
  for (let attempt = 0; attempt <= REFERENCE_INDEX_RETRIES; attempt++) {
    for (const documentId of request.documentIds) {
      const result = await access.canReadAttachment({
        documentId,
        attachmentRef: request.ref,
        ...caller,
      });
      if (result.kind === "allowed") return true;
    }
    if (attempt < REFERENCE_INDEX_RETRIES) {
      await new Promise((resolve) => setTimeout(resolve, retryMs));
    }
  }
  return false;
}

// The trigger read model lives exactly as long as its runtime: tearDown takes
// it off the coordinator, so a later compose in this process can register.
interface TriggersRegistration {
  tornDown: boolean;
  detach?: () => void;
}

// Live registration is the capability the attachment reference index needs
// too, so a coordinator without it reads unavailable for the same reason.
async function registerWorkflowTriggersReadModel(
  engine: WorkflowEngineModule,
  runtime: WorkflowEngine.WorkflowRuntimeService,
  clientModule: InProcessReactorClientModule | undefined,
  registration: TriggersRegistration,
): Promise<WorkflowTriggersCapability> {
  const reactorModule = clientModule?.reactorModule;
  if (!reactorModule) {
    return {
      status: "unavailable",
      reason: "in-process-reactor-module-unavailable",
    };
  }

  const coordinator = reactorModule.readModelCoordinator;
  if (!supportsLiveReadModelRegistration(coordinator)) {
    return {
      status: "unavailable",
      reason: "live-read-model-registration-unsupported",
    };
  }

  // Schema-qualified: the cursor row lives in the reactor's own ViewState.
  const readModel = new engine.WorkflowTriggersReadModel(
    (reactorModule.database as unknown as Kysely<unknown>).withSchema(
      REACTOR_SCHEMA,
    ) as unknown as Kysely<DocumentViewDatabase>,
    reactorModule.operationIndex,
    reactorModule.writeCache,
    reactorModule.processorManagerConsistencyTracker,
    runtime,
  );
  await readModel.init();
  // Torn down while it replayed: registered now, it would outlive the runtime.
  if (registration.tornDown) return SINGLETON_LOST;
  coordinator.addReadModel(
    readModel,
    engine.WORKFLOW_TRIGGERS_READ_MODEL_STAGE,
  );
  registration.detach = () => coordinator.removeReadModel(readModel);

  return { status: "available" };
}

// The runtime holds pieces; reactor-api is what resolves them. Rebound on
// every change, so a package rebuilt while this runs needs no restart.
export function bindPackagePieces(
  registry: { setPieces(pieces: readonly PackagePieceEntry[]): void },
  source: IPackagePieceSource,
): void {
  // Sorted by package name, so which package keeps a contested piece is stable.
  const apply = (byPackage: Map<string, PackagePieceEntry[]>) => {
    registry.setPieces(
      [...byPackage.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .flatMap(([, pieces]) => pieces),
    );
  };
  // The initial load already happened inside startAPI, so what it reported is
  // read here rather than waited for.
  apply(source.getPieces());
  source.onPiecesChange(apply);
}

// Builds the runtime, registers its intake, and returns its GraphQL face plus
// the lifecycle the host drives. The engine loads lazily: off means unloaded.
export async function composeWorkflowRuntime(
  deps: ComposeWorkflowRuntimeDeps,
): Promise<ComposedWorkflowRuntime> {
  const load = deps.load ?? (() => import("@powerhousedao/reactor-workflow"));

  let engine: WorkflowEngineModule;
  try {
    engine = await load();
  } catch (error) {
    throw new Error(
      "Workflows are enabled but @powerhousedao/reactor-workflow could not be loaded",
      { cause: error },
    );
  }

  // BEFORE anything else touches the run journal. Opening the journal runs
  // its orphan/abandoned sweeps, which close out every RUNNING and PENDING
  // run that is not this process's — i.e. a second replica booting fails the
  // first replica's live runs. The claim is what makes the plan's singleton
  // decision structural instead of documented; it refuses by name.
  const loss: SingletonLoss = { lost: false };
  const lease =
    deps.singletonLease === false
      ? undefined
      : await engine.acquireWorkflowSingletonLease({
          relationalDb: deps.relationalDb,
          logger: deps.logger,
          ...(deps.storageId ? { storageId: deps.storageId } : {}),
          selfFence: deps.exclusiveJournal !== true,
          exclusive: deps.exclusiveJournal === true,
          onLost: (lost) => {
            loss.lost = true;
            if (lost.reason === "taken") loss.heldBy = lost.heldBy;
            loss.tearDown?.();
            // While composing, the compose itself fails with a conflict and
            // the host retries the claim.
            if (loss.composed) deps.onSingletonLost?.(lost);
          },
        });

  try {
    const composed = await composeClaimed(engine, deps, lease, loss);
    if (loss.lost) throw singletonLostError(engine, loss, lease);
    loss.composed = true;
    return composed;
  } catch (error) {
    // Renewing since the claim, so a compose that fails hands it back, after
    // stopping whatever runtime it had already built.
    loss.tearDown?.();
    await lease?.release();
    throw error;
  }
}

type SingletonLease = Awaited<
  ReturnType<WorkflowEngineModule["acquireWorkflowSingletonLease"]>
>;

// Losing the lease shuts the runtime down; tearDown is set once it exists.
interface SingletonLoss {
  lost: boolean;
  composed?: boolean;
  heldBy?: string;
  tearDown?: () => void;
}

function singletonLostError(
  engine: WorkflowEngineModule,
  loss: SingletonLoss,
  lease: SingletonLease | undefined,
): Error {
  return new engine.WorkflowSingletonConflictError(
    loss.heldBy ?? "unknown",
    "unknown",
    lease?.owner ?? "unknown",
  );
}

async function composeClaimed(
  engine: WorkflowEngineModule,
  deps: ComposeWorkflowRuntimeDeps,
  lease: SingletonLease | undefined,
  loss: SingletonLoss,
): Promise<ComposedWorkflowRuntime> {
  // The same registry the host installs packages from, so a piece it indexes
  // is reachable without a second setting to keep in step.
  engine.setPieceRegistryUrl(deps.pieceRegistryUrl);

  // Before the runtime exists: a restored trigger asks for a piece as soon as
  // the supervisor starts, and the catalog is served from the same holder.
  if (deps.pieces) bindPackagePieces(engine.packagePieces, deps.pieces);

  // Creating the runtime opens the journal, whose sweeps fail every run not
  // in this process: never after the lease has gone.
  if (loss.lost) throw singletonLostError(engine, loss, lease);
  const access = reactorAccessOf(deps.clientModule);
  const models = deps.models;
  const runtime = engine.createWorkflowRuntime({
    relationalDb: deps.relationalDb,
    secretsKeyFile: deps.secretsKeyFile,
    ...(deps.oauthApps?.length ? { oauthApps: deps.oauthApps } : {}),
    reactorClient: deps.reactorClient,
    assertCanRead: readAssertion(deps.authorizationService, deps.reactorClient),
    subjectOf: (caller) => callerSubject((caller as Context).user),
    assertCanWrite: writeAssertion(
      deps.authorizationService,
      deps.reactorClient,
    ),
    // Unknown flags leave it absent, which the engine takes as on.
    ...(deps.clientModule?.reactorModule
      ? { authEnforcement: access.authEnforcement }
      : {}),
    hostPrincipal: hostPrincipalOf(access),
    hostIdentity: hostIdentityOf(access),
    ...(deps.indexQueries
      ? {
          queryIndex: indexQueryFor(
            deps.indexQueries,
            deps.clientModule,
            deps.authorizationService,
            deps.hostSessionOfKey,
          ),
        }
      : {}),
    ...(models
      ? {
          modelManifest: () => models.modelManifest(),
          modelEntries: (documentType: string) =>
            models.modelEntries(documentType),
        }
      : {}),
    webhooks: deps.webhooks,
    waitpointBaseUrl: deps.http ? waitpointBaseUrlOf(deps.http) : undefined,
    attachments: deps.attachments,
    canReadAttachmentRef: attachmentReadPolicy(
      deps.attachmentAccess,
      undefined,
      deps.hostSessionOfKey,
    ),
    logger: deps.logger,
    ...(deps.reactorThreads ? { reactorThreads: deps.reactorThreads } : {}),
    ...(deps.telemetry ? { telemetry: deps.telemetry } : {}),
  });

  // Set before anything below can throw, so a failed compose stops it.
  const routes: {
    oauthCallback?: ScopedRouteHandle;
    waitpoints?: ScopedRouteHandle[];
  } = {};
  const registration: TriggersRegistration = { tornDown: false };
  const tearDown = () => {
    if (registration.tornDown) return;
    registration.tornDown = true;
    routes.oauthCallback?.dispose();
    for (const handle of routes.waitpoints ?? []) handle.dispose();
    runtime.shutdown();
    // After the shutdown, so a batch already queued for it is refused and
    // replays on the next owner instead of being acknowledged here.
    registration.detach?.();
  };
  loss.tearDown = tearDown;

  const triggers = await registerWorkflowTriggersReadModel(
    engine,
    runtime,
    deps.clientModule,
    registration,
  );
  // Lost while registering: mount nothing a torn-down runtime would leave.
  if (registration.tornDown) throw singletonLostError(engine, loss, lease);
  if (triggers.status === "available") {
    deps.logger.info(
      `Workflow trigger read model registered (${engine.WORKFLOW_TRIGGERS_READ_MODEL}, ${engine.WORKFLOW_TRIGGERS_READ_MODEL_STAGE})`,
    );
  } else {
    // Loudly: the runtime still serves GraphQL and still runs webhook and
    // schedule triggers, so nothing else says the document ones are dead.
    deps.logger.error(
      "Workflow document triggers are NOT armed (@reason): this reactor's " +
        "read-model coordinator takes no live registration, so no document " +
        "operation reaches the runtime. Webhook and schedule triggers are " +
        "unaffected.",
      triggers.reason,
    );
  }

  let stopped = false;
  if (deps.http) {
    routes.oauthCallback = registerOAuthCallback(deps.http, runtime);
    routes.waitpoints = registerWaitpointRoutes(deps.http, runtime);
  }

  return {
    subgraph: createWorkflowRuntimeSubgraph(
      runtime,
      deps.http ? { callbackUrl: callbackUrlOf(deps.http) } : undefined,
      access,
    ),
    get triggers() {
      return loss.lost ? SINGLETON_LOST : triggers;
    },
    ...(lease ? { singletonOwner: lease.owner } : {}),
    secrets: () => runtime.secrets(),

    async start() {
      if (registration.tornDown) return;
      // The endpoint family first: a restored webhook trigger asks for its URL
      // as soon as the supervisor starts.
      await runtime.registerWebhookEndpoint();
      // Lost or stopped while registering.
      if (loss.lost || stopped) return;
      runtime.startTriggerSupervisor();
      // So the first search in the editor finds the catalog indexed.
      runtime.warmPieceSearch();
    },

    async stop() {
      if (stopped) return;
      stopped = true;
      tearDown();
      // Released, so the next boot owns workflows immediately instead of
      // waiting out the lease TTL.
      await lease?.release();
    },
  };
}
