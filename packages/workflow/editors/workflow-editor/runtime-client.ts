// Design-time channel to the workflow-runtime subgraph: piece descriptors,
// option resolution, runs and secrets. Not document-model coupled.
import {
  ambientRenownTokenProvider,
  fetchWithBearer,
  type BearerTarget,
} from "@powerhousedao/reactor-browser/graphql-client";
import {
  POLL_INTERVAL_PROP,
  type BlockForm,
  type BlockFormProp,
  type ErrorHandlingDefaults,
  type PropertyGroup,
} from "./ui/forms.js";
import {
  isCoreBlock,
  isReactorPieceBlock,
  type BlockRef,
} from "./ui/blocks.js";
import { checkTriggerStrategy } from "@powerhousedao/pieces-framework/workflow";

/** A switchboard's workflow-runtime subgraph, beside its GraphQL gateway. */
export function workflowRuntimeUrl(switchboard: {
  graphqlUrl: string;
}): string {
  return `${switchboard.graphqlUrl.replace(/\/+$/, "")}/workflow-runtime`;
}

export interface Transport {
  url: string;
  gql: <T>(query: string, variables: Record<string, unknown>) => Promise<T>;
}

export interface RuntimeClientOptions {
  fetch?: typeof fetch;
  // Bearer token source; defaults to the ambient Renown token. The token names
  // `target.aud`: a 6.4 switchboard refuses one that names no host.
  token?: (target?: BearerTarget) => Promise<string | null | undefined>;
  // Aborts every request of this client, e.g. when the user stops a turn.
  signal?: AbortSignal;
}

function createTransport(
  url: string,
  options: RuntimeClientOptions,
): Transport {
  const doFetch = options.fetch ?? ((input, init) => fetch(input, init));
  const tokenOf = options.token ?? ambientRenownTokenProvider;
  return {
    url,
    gql: (query, variables) =>
      gql(url, doFetch, tokenOf, query, variables, options.signal),
  };
}

// A runtime error with its GraphQL extension code, when the server sent one,
// or one of this client's: RUNTIME_UNREACHABLE, RUNTIME_REFUSED,
// NO_WORKFLOW_RUNTIME, RUNTIME_HTTP_ERROR.
export class RuntimeRequestError extends Error {
  constructor(
    message: string,
    readonly code?: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "RuntimeRequestError";
  }
}

// The workflow document hasn't reached the runtime yet; the call can be retried.
export function isSyncingError(error: unknown): boolean {
  return (
    error instanceof RuntimeRequestError && error.code === "WORKFLOW_SYNCING"
  );
}

async function gql<T>(
  url: string,
  doFetch: typeof fetch,
  tokenOf: NonNullable<RuntimeClientOptions["token"]>,
  query: string,
  variables: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<T> {
  // Mirrors the reactor-browser switchboard AI tool's auth: attach the
  // Renown bearer token when one is available, else go out anonymously.
  let response: Response;
  try {
    ({ response } = await fetchWithBearer(
      url,
      async (target) => (await tokenOf(target)) ?? undefined,
      (token) =>
        doFetch(url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(token ? { authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ query, variables }),
          signal,
        }),
    ));
  } catch (error) {
    if (signal?.aborted) throw error;
    // A refused connection, a CORS refusal or a dropped network: the
    // browser says only "Failed to fetch", so say where it went.
    throw new RuntimeRequestError(
      `The workflow runtime at ${url} could not be reached: ${
        error instanceof Error ? error.message : String(error)
      }`,
      "RUNTIME_UNREACHABLE",
      { cause: error },
    );
  }
  if (response.status === 401 || response.status === 403) {
    throw new RuntimeRequestError(
      `The workflow runtime at ${url} refused the request (HTTP ${response.status}). Sign in and try again.`,
      "RUNTIME_REFUSED",
    );
  }
  if (response.status === 404) {
    throw new RuntimeRequestError(
      `No workflow runtime answers at ${url} (HTTP 404): its switchboard runs no workflows.`,
      "NO_WORKFLOW_RUNTIME",
    );
  }
  let body: {
    data?: T;
    errors?: { message: string; extensions?: { code?: unknown } }[];
  } | null;
  try {
    body = (await response.json()) as typeof body;
  } catch (error) {
    throw new RuntimeRequestError(
      `The workflow runtime at ${url} answered HTTP ${response.status} without a GraphQL response.`,
      "RUNTIME_HTTP_ERROR",
      { cause: error },
    );
  }
  const first = body?.errors?.[0];
  if (first) {
    const code = first.extensions?.code;
    throw new RuntimeRequestError(
      first.message,
      typeof code === "string" ? code : undefined,
    );
  }
  if (!response.ok) {
    throw new RuntimeRequestError(
      `The workflow runtime at ${url} answered HTTP ${response.status}.`,
      "RUNTIME_HTTP_ERROR",
    );
  }
  if (!body?.data) throw new Error("Empty GraphQL response");
  return body.data;
}

interface BlockEntryDescriptor {
  displayName: string;
  description?: string;
  requireAuth: boolean;
  requireReactor?: string;
  props: BlockFormProp[];
  ports?: string[];
  // Triggers only; read through checkTriggerStrategy.
  strategy?: string;
  display?: string;
  propertyGroups?: PropertyGroup[];
  classification?: string;
  errorHandlingOptions?: ErrorHandlingDefaults;
  // Actions only.
  defaultTimeoutSeconds?: number;
  defaultRetry?: { maxAttempts?: number };
}

interface BlockDescriptorResult {
  workflowRuntime: {
    blockDescriptor: {
      displayName: string;
      auth?: unknown;
      action?: BlockEntryDescriptor;
      trigger?: BlockEntryDescriptor;
    } | null;
  };
}

// The GraphQL BlockInput for a block.
export function blockInput(block: BlockRef) {
  return {
    pieceName: block.pieceName,
    pieceVersion: block.pieceVersion,
    name: block.name,
    kind: block.kind,
  };
}

function actionDefaultsOf(
  entry: BlockEntryDescriptor,
): Pick<BlockForm, "actionDefaults"> {
  const timeoutSeconds = entry.defaultTimeoutSeconds;
  const retryAttempts = entry.defaultRetry?.maxAttempts;
  if (timeoutSeconds === undefined && retryAttempts === undefined) return {};
  return {
    actionDefaults: {
      ...(timeoutSeconds !== undefined ? { timeoutSeconds } : {}),
      ...(retryAttempts !== undefined ? { retryAttempts } : {}),
    },
  };
}

export function getBlockForm(
  t: Transport,
  block: BlockRef,
): Promise<BlockForm | null> {
  return t
    .gql<BlockDescriptorResult>(
      `query Descriptor($block: BlockInput!) {
        workflowRuntime { blockDescriptor(block: $block) }
      }`,
      { block: blockInput(block) },
    )
    .then((data) => {
      const descriptor = data.workflowRuntime.blockDescriptor;
      const entry = descriptor?.action ?? descriptor?.trigger;
      if (!descriptor || !entry) return null;
      const isTrigger = !descriptor.action && Boolean(descriptor.trigger);
      const strategy = isTrigger
        ? checkTriggerStrategy(entry.strategy)
        : undefined;
      // The runtime refuses it too, so no form is drawn for it.
      if (strategy && "issue" in strategy) throw new Error(strategy.issue);
      const delivery = strategy?.delivery;
      // A poll cadence only means something for a piece trigger the reactor
      // polls; the reactor piece's are fed by the host, core ones fire themselves.
      const polled =
        delivery === "poll" &&
        !isCoreBlock(block) &&
        !isReactorPieceBlock(block);
      const props = entry.props;
      return {
        // A core block belongs to no piece worth naming.
        title: isCoreBlock(block)
          ? entry.displayName
          : `${descriptor.displayName} · ${entry.displayName}`,
        requireAuth: entry.requireAuth,
        ...(entry.requireReactor === "read" || entry.requireReactor === "write"
          ? { requireReactor: entry.requireReactor }
          : {}),
        auth: !descriptor.auth
          ? ("none" as const)
          : entry.requireAuth
            ? ("required" as const)
            : ("optional" as const),
        props: polled ? [...props, POLL_INTERVAL_PROP] : props,
        ...(entry.ports ? { ports: entry.ports } : {}),
        ...(delivery ? { triggerDelivery: delivery } : {}),
        ...(entry.display ? { display: entry.display } : {}),
        ...(entry.description ? { description: entry.description } : {}),
        ...(entry.propertyGroups
          ? { propertyGroups: entry.propertyGroups }
          : {}),
        ...(entry.classification
          ? { classification: entry.classification }
          : {}),
        ...(entry.errorHandlingOptions
          ? { errorHandling: entry.errorHandlingOptions }
          : {}),
        ...actionDefaultsOf(entry),
      };
    });
}

export interface PieceSummary {
  name: string;
  displayName: string;
  description: string;
  logoUrl: string;
  version: string;
  actionCount: number;
  triggerCount: number;
  // Activepieces category ids, e.g. ARTIFICIAL_INTELLIGENCE, SALES_AND_CRM.
  categories: string[];
  // Absent from runtimes older than the field; read as "activepieces".
  source?: PieceSource;
  // PieceAuth descriptor, verbatim from the piece; null when authless.
  auth?: unknown;
  // Why none of the piece's blocks can run on this reactor.
  unsupported?: string | null;
  deprecated?: boolean;
  // A package piece shadowing a published one: the version published.
  publishedVersion?: string;
}

// One action of a piece, at the version the listing answered with.
export interface PieceActionEntry {
  pieceName: string;
  pieceVersion: string;
  name: string;
  displayName: string;
  description: string;
  unsupported?: string | null;
}

interface PieceListing<T> {
  name: string;
  version: string;
  entries: T[];
}

function atVersion<T>(listing: PieceListing<T>) {
  return listing.entries.map((entry) => ({
    ...entry,
    pieceName: listing.name,
    pieceVersion: listing.version,
  }));
}

export function fetchPieceCatalog(t: Transport): Promise<PieceSummary[]> {
  return t
    .gql<{
      workflowRuntime: { pieceCatalog: PieceSummary[] };
    }>(`query Catalog { workflowRuntime { pieceCatalog } }`, {})
    .then((data) => data.workflowRuntime.pieceCatalog);
}

export async function fetchPieceActions(
  t: Transport,
  packageName: string,
): Promise<PieceActionEntry[]> {
  const data = await t.gql<{
    workflowRuntime: {
      pieceActions: {
        name: string;
        version: string;
        actions: Omit<PieceActionEntry, "pieceName" | "pieceVersion">[];
      };
    };
  }>(
    `query Actions($packageName: String!) {
      workflowRuntime { pieceActions(packageName: $packageName) }
    }`,
    { packageName },
  );
  const listing = data.workflowRuntime.pieceActions;
  return atVersion({ ...listing, entries: listing.actions });
}

export interface PieceTriggerEntry {
  pieceName: string;
  pieceVersion: string;
  name: string;
  displayName: string;
  description: string;
  strategy: string;
  unsupported?: string | null;
}

export async function fetchPieceTriggers(
  t: Transport,
  packageName: string,
): Promise<PieceTriggerEntry[]> {
  const data = await t.gql<{
    workflowRuntime: {
      pieceTriggers: {
        name: string;
        version: string;
        triggers: Omit<PieceTriggerEntry, "pieceName" | "pieceVersion">[];
      };
    };
  }>(
    `query Triggers($packageName: String!) {
      workflowRuntime { pieceTriggers(packageName: $packageName) }
    }`,
    { packageName },
  );
  const listing = data.workflowRuntime.pieceTriggers;
  return atVersion({ ...listing, entries: listing.triggers });
}

export interface BlockSearchHit {
  pieceName: string;
  pieceVersion: string;
  // The action or trigger name.
  name: string;
  pieceDisplayName: string;
  logoUrl: string;
  displayName: string;
  description: string;
  kind: "action" | "trigger";
  strategy: string | null;
  unsupported: string | null;
}

export type PieceSource = "local" | "registry" | "activepieces";

export interface PieceSearchMatch {
  pieceName: string;
  pieceVersion: string;
  displayName: string;
  description: string;
  logoUrl: string;
  categories: string[];
  source: PieceSource;
  deprecated: boolean | null;
  unsupported: string | null;
  // Every query token matched the piece's own name.
  namedPiece: boolean;
  blocks: BlockSearchHit[];
}

export interface PieceSearchResult {
  status: "ready" | "indexing" | "error";
  pieces: PieceSearchMatch[];
  indexedPieces: number;
  error: string | null;
}

export interface PieceSearchFilter {
  kind: "action" | "trigger";
  sources?: readonly PieceSource[];
  categories?: readonly string[];
  limit?: number;
}

// Catalog-wide search grouped by piece; "indexing" on the very first calls.
export async function searchPieces(
  t: Transport,
  query: string,
  filter: PieceSearchFilter,
): Promise<PieceSearchResult> {
  const data = await t.gql<{
    workflowRuntime: { searchPieces: PieceSearchResult };
  }>(
    `query SearchPieces($query: String!, $kind: String!, $sources: [String!], $categories: [String!], $limit: Int) {
      workflowRuntime { searchPieces(query: $query, kind: $kind, sources: $sources, categories: $categories, limit: $limit) {
        status indexedPieces error
        pieces {
          pieceName pieceVersion displayName description logoUrl categories source deprecated unsupported namedPiece
          blocks { pieceName pieceVersion name pieceDisplayName logoUrl displayName description kind strategy unsupported }
        }
      } }
    }`,
    {
      query,
      kind: filter.kind,
      sources: filter.sources ?? null,
      categories: filter.categories ?? null,
      limit: filter.limit ?? null,
    },
  );
  return data.workflowRuntime.searchPieces;
}

export interface OutputTreeNode {
  name: string;
  type: string;
  description?: string;
  children?: OutputTreeNode[];
}

export interface OutputTree {
  source: "schema" | "sample" | "static" | "none" | "test";
  nodes: OutputTreeNode[];
  // source "test" only: the last test's output and when it ran.
  sample?: unknown;
  testedAt?: string;
  runId?: string;
}

export function fetchBlockOutputTree(
  t: Transport,
  block: BlockRef,
  config: unknown,
): Promise<OutputTree> {
  return t
    .gql<{ workflowRuntime: { blockOutputTree: OutputTree } }>(
      `query OutputTree($block: BlockInput!, $config: Unknown) {
        workflowRuntime { blockOutputTree(block: $block, config: $config) }
      }`,
      { block: blockInput(block), config: config ?? {} },
    )
    .then((data) => data.workflowRuntime.blockOutputTree);
}

// A draft step's or trigger's tree: its last test output, else its shape.
export function fetchStepOutputTree(
  t: Transport,
  workflowId: string,
  stepId: string,
): Promise<OutputTree> {
  return t
    .gql<{ workflowRuntime: { stepOutputTree: OutputTree } }>(
      `query StepOutputTree($workflowId: String!, $stepId: String!) {
        workflowRuntime { stepOutputTree(workflowId: $workflowId, stepId: $stepId) }
      }`,
      { workflowId, stepId },
    )
    .then((data) => data.workflowRuntime.stepOutputTree);
}

export interface ConnectionSummary {
  id: string;
  name: string;
  connectorId: string;
  authType: string;
  status: string;
  accountLabel: string | null;
}

// Never persisted: the server scopes this list to the caller's read access.
export function fetchConnections(t: Transport): Promise<ConnectionSummary[]> {
  return t
    .gql<{
      workflowRuntime: { connections: ConnectionSummary[] };
    }>(
      `query Connections { workflowRuntime { connections { id name connectorId authType status accountLabel } } }`,
      {},
    )
    .then((data) => data.workflowRuntime.connections);
}

export interface ConnectionCheckResult {
  ok: boolean;
  detail: string;
  accountLabel: string | null;
}

// Runs the piece's own connection check against a document's stored credentials.
// No secrets cross this boundary: the subgraph resolves refs server-side.
export function checkConnection(
  t: Transport,
  connectionId: string,
): Promise<ConnectionCheckResult> {
  return t
    .gql<{
      workflowRuntime: { checkConnection: ConnectionCheckResult };
    }>(
      `mutation CheckConnection($connectionId: String!) {
      workflowRuntime {
        checkConnection(connectionId: $connectionId) {
          ok
          detail
          accountLabel
        }
      }
    }`,
      { connectionId },
    )
    .then((data) => data.workflowRuntime.checkConnection);
}

// What the editor needs to decide on sign-in.
export interface ReactorAccessInfo {
  authEnforcement: boolean;
  // Null for a caller who is not signed in.
  reactorIdentity: { address: string | null; key: string } | null;
  authConditions: boolean | null;
}

export function fetchReactorAccess(t: Transport): Promise<ReactorAccessInfo> {
  return t
    .gql<{ workflowRuntime: ReactorAccessInfo }>(
      `query ReactorAccess {
        workflowRuntime { authEnforcement reactorIdentity { address key } authConditions }
      }`,
      {},
    )
    .then((data) => data.workflowRuntime);
}

// Why the runtime would not arm the workflow's reactor access; null when it would.
export function fetchReactorAccessDenial(
  t: Transport,
  workflowId: string,
): Promise<string | null> {
  return t
    .gql<{ workflowRuntime: { reactorAccessDenial: string | null } }>(
      `query ReactorAccessDenial($workflowId: String!) {
        workflowRuntime { reactorAccessDenial(workflowId: $workflowId) }
      }`,
      { workflowId },
    )
    .then((data) => data.workflowRuntime.reactorAccessDenial);
}

export interface OAuthStart {
  state: string;
  authorizationUrl: string;
  redirectUri: string;
  expiresAt: string;
}

export interface OAuthAttempt {
  connectionId: string;
  status: "PENDING" | "EXCHANGING" | "OK" | "ERROR";
  error: string | null;
}

// The redirect an OAuth2 app registers, absolute: a bare path from a host
// that doesn't know its origin is resolved against the URL it is reached at.
export async function fetchOAuthRedirectUri(
  t: Transport,
): Promise<string | null> {
  const data = await t.gql<{
    workflowRuntime: { oauthRedirectUri: string | null };
  }>(`query OAuthRedirectUri { workflowRuntime { oauthRedirectUri } }`, {});
  const uri = data.workflowRuntime.oauthRedirectUri;
  return uri === null ? null : new URL(uri, t.url).href;
}

export async function startOAuth(
  t: Transport,
  connectionId: string,
  options: { redirectUri?: string; returnUrl?: string } = {},
): Promise<OAuthStart> {
  const data = await t.gql<{ workflowRuntime: { startOAuth: OAuthStart } }>(
    `mutation StartOAuth($connectionId: String!, $redirectUri: String, $returnUrl: String) {
      workflowRuntime {
        startOAuth(connectionId: $connectionId, redirectUri: $redirectUri, returnUrl: $returnUrl) {
          state authorizationUrl redirectUri expiresAt
        }
      }
    }`,
    {
      connectionId,
      redirectUri: options.redirectUri ?? null,
      returnUrl: options.returnUrl ?? null,
    },
  );
  return data.workflowRuntime.startOAuth;
}

export async function fetchOAuthAttempt(
  t: Transport,
  state: string,
): Promise<OAuthAttempt | null> {
  const data = await t.gql<{
    workflowRuntime: { oauthAttempt: OAuthAttempt | null };
  }>(
    `query OAuthAttempt($state: String!) {
      workflowRuntime { oauthAttempt(state: $state) { connectionId status error } }
    }`,
    { state },
  );
  return data.workflowRuntime.oauthAttempt;
}

export interface SecretStat {
  ref: string;
  label: string | null;
  // Null for a secret minted before secrets had owners.
  ownerId: string | null;
  // Whether this caller may rotate or delete it; else a save mints a new one.
  manageable: boolean;
  version: number;
  status: "ACTIVE" | "DELETED";
  createdAt: string;
  updatedAt: string;
}

const SECRET_FIELDS =
  "ref label ownerId manageable version status createdAt updatedAt";

// Mints a secret for the connection or workflow documentId; only that
// document resolves it, and only the returned ref ever enters it.
export async function createSecret(
  t: Transport,
  documentId: string,
  value: string,
  label?: string,
): Promise<SecretStat> {
  const data = await t.gql<{ workflowRuntime: { createSecret: SecretStat } }>(
    `mutation CreateSecret($value: String!, $label: String, $documentId: String!) {
      workflowRuntime { createSecret(value: $value, label: $label, documentId: $documentId) { ${SECRET_FIELDS} } }
    }`,
    { value, label: label ?? null, documentId },
  );
  return data.workflowRuntime.createSecret;
}

// Same ref, version+1; referencing documents stay untouched.
export async function rotateSecret(
  t: Transport,
  ref: string,
  value: string,
): Promise<SecretStat> {
  const data = await t.gql<{ workflowRuntime: { rotateSecret: SecretStat } }>(
    `mutation RotateSecret($ref: String!, $value: String!) {
      workflowRuntime { rotateSecret(ref: $ref, value: $value) { ${SECRET_FIELDS} } }
    }`,
    { ref, value },
  );
  return data.workflowRuntime.rotateSecret;
}

// Metadata only; null for unknown or legacy refs.
export async function fetchSecretStat(
  t: Transport,
  ref: string,
): Promise<SecretStat | null> {
  const data = await t.gql<{ workflowRuntime: { secret: SecretStat | null } }>(
    `query Secret($ref: String!) {
      workflowRuntime { secret(ref: $ref) { ${SECRET_FIELDS} } }
    }`,
    { ref },
  );
  return data.workflowRuntime.secret;
}

export interface WebhookEndpointRecord {
  workflowId: string;
  url: string;
  // False when `url` is a bare path because the reactor has no public origin.
  absoluteUrl: boolean;
  armed: boolean;
  createdAt: string;
}

// Never cached: the runtime mints the endpoint on the first call and `armed`
// tracks the workflow's status.
export async function fetchWebhookEndpoint(
  t: Transport,
  workflowId: string,
  driveId?: string,
): Promise<WebhookEndpointRecord | null> {
  const data = await t.gql<{
    workflowRuntime: { webhookEndpoint: WebhookEndpointRecord | null };
  }>(
    `query WebhookEndpoint($workflowId: String!, $driveId: String) {
      workflowRuntime {
        webhookEndpoint(workflowId: $workflowId, driveId: $driveId) {
          workflowId url absoluteUrl armed createdAt
        }
      }
    }`,
    { workflowId, driveId: driveId ?? null },
  );
  return data.workflowRuntime.webhookEndpoint;
}

export async function testTrigger(
  t: Transport,
  workflowId: string,
  driveId?: string,
): Promise<unknown> {
  const data = await t.gql<{ workflowRuntime: { testTrigger: unknown } }>(
    `mutation TestTrigger($workflowId: String!, $driveId: String) {
      workflowRuntime { testTrigger(workflowId: $workflowId, driveId: $driveId) }
    }`,
    { workflowId, driveId: driveId ?? null },
  );
  return data.workflowRuntime.testTrigger;
}

export interface CoreTriggerTestOptions {
  // The manual trigger: the sample payload.
  payload?: unknown;
  // The webhook trigger: how long to wait for a delivery (default and cap 300).
  timeoutSeconds?: number;
  // Lets the runtime wait for a workflow that hasn't synced yet.
  driveId?: string;
}

// Tests the draft trigger, core ones included: manual saves `payload`, schedule
// samples a fire now, webhook resolves with the next delivery to its endpoint.
export async function testCoreTrigger(
  t: Transport,
  workflowId: string,
  options: CoreTriggerTestOptions = {},
): Promise<unknown> {
  const data = await t.gql<{ workflowRuntime: { testTrigger: unknown } }>(
    `mutation TestCoreTrigger($workflowId: String!, $payload: Unknown, $timeoutSeconds: Int, $driveId: String) {
      workflowRuntime {
        testTrigger(workflowId: $workflowId, payload: $payload, timeoutSeconds: $timeoutSeconds, driveId: $driveId)
      }
    }`,
    {
      workflowId,
      payload: options.payload ?? null,
      timeoutSeconds: options.timeoutSeconds ?? null,
      driveId: options.driveId ?? null,
    },
  );
  return data.workflowRuntime.testTrigger;
}

// Stops a waiting webhook test; false when none was waiting.
export async function cancelTriggerTest(
  t: Transport,
  workflowId: string,
): Promise<boolean> {
  const data = await t.gql<{ workflowRuntime: { cancelTriggerTest: boolean } }>(
    `mutation CancelTriggerTest($workflowId: String!) {
      workflowRuntime { cancelTriggerTest(workflowId: $workflowId) }
    }`,
    { workflowId },
  );
  return data.workflowRuntime.cancelTriggerTest;
}

export interface StepTestResult {
  // Null when the test never started, e.g. `Test "fetch" first`.
  runId: string | null;
  // INDETERMINATE: a write the step asked for may have landed.
  status: "SUCCEEDED" | "FAILED" | "INDETERMINATE";
  output: unknown;
  error: string | null;
  // The thrown error's name, e.g. ReactorAccessDeniedError.
  errorName: string | null;
  durationMs: number;
}

// Runs one draft step against the latest test outputs of the blocks it reads.
export async function testStep(
  t: Transport,
  workflowId: string,
  stepId: string,
  driveId?: string,
): Promise<StepTestResult> {
  const data = await t.gql<{ workflowRuntime: { testStep: StepTestResult } }>(
    `mutation TestStep($workflowId: String!, $stepId: String!, $driveId: String) {
      workflowRuntime {
        testStep(workflowId: $workflowId, stepId: $stepId, driveId: $driveId) {
          runId status output error errorName durationMs
        }
      }
    }`,
    { workflowId, stepId, driveId: driveId ?? null },
  );
  return data.workflowRuntime.testStep;
}

export type BlockMatch =
  | "exact"
  | "compatible"
  | "fallback"
  | "installed"
  | "missing";

export interface BlockResolution {
  // The trigger's or step's id.
  stepId: string;
  pieceName: string;
  // The version the block pins.
  pieceVersion: string;
  name: string;
  kind: "action" | "trigger";
  // Null when nothing resolves.
  resolvedVersion: string | null;
  source: "local" | "registry" | "activepieces" | "npm" | null;
  match: BlockMatch;
  // Why the version that runs differs from the pin, or why nothing resolves.
  note: string | null;
  // Newest version any source offers.
  latestVersion: string | null;
}

// Every block of the draft, trigger first, as the runtime would run it.
export async function blockResolutions(
  t: Transport,
  workflowId: string,
): Promise<BlockResolution[]> {
  const data = await t.gql<{
    workflowRuntime: { blockResolutions: BlockResolution[] };
  }>(
    `query BlockResolutions($workflowId: String!) {
      workflowRuntime {
        blockResolutions(workflowId: $workflowId) {
          stepId pieceName pieceVersion name kind resolvedVersion source match note latestVersion
        }
      }
    }`,
    { workflowId },
  );
  return data.workflowRuntime.blockResolutions;
}

export interface RunStepRecord {
  stepId: string;
  stepKey: string;
  // One loop iteration: "<loop>[<i>]/<step>", i from 1; null for the step's own row.
  path?: string | null;
  pieceName: string;
  // The action the step ran, or the trigger a trigger test sampled.
  blockName: string;
  status: string;
  // Undefined on a listing row (fetchRunsPage); fetchRun reads them.
  input: unknown;
  output: unknown;
  port: string | null;
  error: string | null;
  errorName: string | null;
  // Null for skipped and replayed steps, and for runs journaled before timings.
  startedAt: string | null;
  endedAt: string | null;
}

export interface RunRecord {
  id: string;
  workflowId: string;
  workflowName: string;
  workflowVersion: number;
  triggerKind: string;
  triggerPayload: unknown;
  status: string;
  error: string | null;
  errorName: string | null;
  startedAt: string;
  endedAt: string | null;
  rerunOf: string | null;
  // Why a finished run is not a plain success, e.g. an edge nothing takes.
  warningNotes: string[];
  // One row per step; a loop body's step holds its last iteration.
  steps: RunStepRecord[];
  // Each loop iteration's rows, in execution order.
  iterations?: RunStepRecord[];
  // Set by fetchRun when it holds only the first iterations: all there are.
  iterationsTotal?: number | null;
  // Read by fetchRun and fetchWaitingRuns; listings leave them out.
  waitpoints?: WaitpointRecord[];
}

export interface ApprovalRequest {
  title: string;
  // Markdown.
  body: string | null;
  approveLabel: string;
  rejectLabel: string;
  reasonRequiredOn: "none" | "reject" | "both";
  // DIDs allowed to decide; empty means anyone with write access.
  approvers: string[];
}

export interface WaitpointRecord {
  id: string;
  runId: string;
  workflowId: string;
  stepId: string;
  stepKey: string;
  stepPath: string;
  pieceName: string;
  blockName: string;
  type: "DELAY" | "WEBHOOK";
  kind: "approval" | "webhook" | "delay";
  status: "PENDING" | "COMPLETED" | "CONSUMED" | "EXPIRED" | "CANCELLED";
  createdAt: string;
  resumeAt: string | null;
  expiresAt: string | null;
  resolvedAt: string | null;
  decidedBy: string | null;
  approval: ApprovalRequest | null;
}

const WAITPOINT_FIELDS = `id runId workflowId stepId stepKey stepPath pieceName
  blockName type kind status createdAt resumeAt expiresAt resolvedAt decidedBy
  approval { title body approveLabel rejectLabel reasonRequiredOn approvers }`;

const RUN_ROW_FIELDS = `id workflowId workflowName workflowVersion triggerKind
  triggerPayload status error errorName startedAt endedAt rerunOf warningNotes`;
const STEP_ROW_FIELDS =
  "stepId stepKey path pieceName blockName status port error errorName startedAt endedAt";

// Splits a loop's iteration rows off the steps, which stay one row per step.
export function withIterations(run: RunRecord): RunRecord {
  const iterations = run.steps.filter((step) => step.path);
  if (iterations.length === 0) return run;
  return {
    ...run,
    steps: run.steps.filter((step) => !step.path),
    iterations,
  };
}
const RUN_FIELDS = `${RUN_ROW_FIELDS} steps { ${STEP_ROW_FIELDS} input output }`;
// A listing row: the steps without their input and output.
const RUN_LIST_FIELDS = `${RUN_ROW_FIELDS} steps { ${STEP_ROW_FIELDS} }`;
const RUN_DETAIL_FIELDS = `${RUN_FIELDS} iterationsTotal waitpoints { ${WAITPOINT_FIELDS} }`;

export interface RunsScope {
  workflowId?: string;
  // Scopes runs to the workflows the drive holds; ignored alongside workflowId.
  driveId?: string;
  limit?: number;
  // Left out by the runtime, so they never cost a page its rows.
  excludeTriggerKinds?: string[];
}

function scopeVariables(scope: RunsScope, limit: number) {
  return {
    workflowId: scope.workflowId ?? null,
    driveId: scope.driveId ?? null,
    excludeTriggerKinds: scope.excludeTriggerKinds ?? null,
    limit: scope.limit ?? limit,
  };
}

export async function fetchRuns(
  t: Transport,
  scope: RunsScope = {},
): Promise<RunRecord[]> {
  const data = await t.gql<{ workflowRuntime: { runs: RunRecord[] } }>(
    `query Runs($workflowId: String, $driveId: String, $limit: Int, $excludeTriggerKinds: [String!]) {
      workflowRuntime { runs(workflowId: $workflowId, driveId: $driveId, limit: $limit, excludeTriggerKinds: $excludeTriggerKinds) { ${RUN_FIELDS} } }
    }`,
    scopeVariables(scope, 30),
  );
  return data.workflowRuntime.runs.map(withIterations);
}

// Steps come without input and output; fetchRun has them.
export interface RunPage {
  items: RunRecord[];
  hasNextPage: boolean;
  cursor: string | null;
}

export async function fetchRunsPage(
  t: Transport,
  scope: RunsScope = {},
  cursor: string | null = null,
): Promise<RunPage> {
  const { limit, ...rest } = scopeVariables(scope, 30);
  const data = await t.gql<{ workflowRuntime: { runsPage: RunPage } }>(
    `query RunsPage($workflowId: String, $driveId: String, $excludeTriggerKinds: [String!], $paging: WorkflowRunsPagingInput) {
      workflowRuntime {
        runsPage(workflowId: $workflowId, driveId: $driveId, excludeTriggerKinds: $excludeTriggerKinds, paging: $paging) {
          items { ${RUN_LIST_FIELDS} } hasNextPage cursor
        }
      }
    }`,
    { ...rest, paging: { limit, cursor } },
  );
  const page = data.workflowRuntime.runsPage;
  return { ...page, items: page.items.map(withIterations) };
}

export async function fetchRun(
  t: Transport,
  runId: string,
): Promise<RunRecord | null> {
  const data = await t.gql<{ workflowRuntime: { run: RunRecord | null } }>(
    `query Run($id: String!) { workflowRuntime { run(id: $id) { ${RUN_DETAIL_FIELDS} } } }`,
    { id: runId },
  );
  const run = data.workflowRuntime.run;
  return run ? withIterations(run) : null;
}

export interface WaitingRunsScope {
  // Every workflow the drive holds; ignored alongside workflowId.
  driveId?: string;
  workflowId?: string;
  first?: number;
}

// WAITING runs with their waitpoints, steps without input and output.
export async function fetchWaitingRuns(
  t: Transport,
  scope: WaitingRunsScope = {},
): Promise<RunRecord[]> {
  const data = await t.gql<{ workflowRuntime: { waitingRuns: RunRecord[] } }>(
    `query WaitingRuns($driveId: String, $workflowId: String, $first: Int) {
      workflowRuntime {
        waitingRuns(driveId: $driveId, workflowId: $workflowId, first: $first) {
          ${RUN_LIST_FIELDS} waitpoints { ${WAITPOINT_FIELDS} }
        }
      }
    }`,
    {
      driveId: scope.driveId ?? null,
      workflowId: scope.workflowId ?? null,
      first: scope.first ?? null,
    },
  );
  return data.workflowRuntime.waitingRuns.map(withIterations);
}

// Approves or rejects a PENDING approval, resuming its run.
export async function resolveWaitpoint(
  t: Transport,
  waitpointId: string,
  approved: boolean,
  reason?: string,
): Promise<WaitpointRecord> {
  const data = await t.gql<{
    workflowRuntime: { resolveWaitpoint: WaitpointRecord };
  }>(
    `mutation ResolveWaitpoint($waitpointId: String!, $approved: Boolean!, $reason: String) {
      workflowRuntime {
        resolveWaitpoint(waitpointId: $waitpointId, approved: $approved, reason: $reason) {
          ${WAITPOINT_FIELDS}
        }
      }
    }`,
    { waitpointId, approved, reason: reason ?? null },
  );
  return data.workflowRuntime.resolveWaitpoint;
}

export interface FireResult {
  runId: string | null;
  status: string;
  error: string | null;
}

export async function fireWorkflow(
  t: Transport,
  workflowId: string,
  payload?: unknown,
): Promise<FireResult> {
  const data = await t.gql<{ workflowRuntime: { fire: FireResult } }>(
    `mutation Fire($workflowId: String!, $payload: Unknown) {
      workflowRuntime { fire(workflowId: $workflowId, payload: $payload) { runId status error } }
    }`,
    { workflowId, payload: payload ?? {} },
  );
  return data.workflowRuntime.fire;
}

// Resume a FAILED run: succeeded steps replay, execution restarts at the
// failure. Returns the new run.
export async function rerunRun(
  t: Transport,
  runId: string,
): Promise<FireResult> {
  const data = await t.gql<{ workflowRuntime: { rerun: FireResult } }>(
    `mutation Rerun($runId: String!) {
      workflowRuntime { rerun(runId: $runId) { runId status error } }
    }`,
    { runId },
  );
  return data.workflowRuntime.rerun;
}

// Cancels a WAITING or PENDING run and its open waitpoints.
export async function cancelRun(
  t: Transport,
  runId: string,
): Promise<FireResult | null> {
  const data = await t.gql<{
    workflowRuntime: { cancelRun: FireResult | null };
  }>(
    `mutation CancelRun($runId: String!) {
      workflowRuntime { cancelRun(runId: $runId) { runId status error } }
    }`,
    { runId },
  );
  return data.workflowRuntime.cancelRun;
}

interface BlockOptionsResult {
  workflowRuntime: { blockOptions: unknown };
}

export async function loadBlockOptions(
  t: Transport,
  block: BlockRef,
  propName: string,
  input: Record<string, unknown>,
  connectionId?: string,
  searchValue?: string,
  // Narrows a reactor-reading resolver to what the step's connection reaches.
  reactorConnectionId?: string,
  // The workflow being edited: what a sub-flow dropdown lists.
  workflowId?: string,
): Promise<unknown> {
  const data = await t.gql<BlockOptionsResult>(
    `query Options($block: BlockInput!, $propName: String!, $input: Unknown, $connectionId: String, $searchValue: String, $reactorConnectionId: String, $workflowId: String) {
      workflowRuntime { blockOptions(block: $block, propName: $propName, input: $input, connectionId: $connectionId, searchValue: $searchValue, reactorConnectionId: $reactorConnectionId, workflowId: $workflowId) }
    }`,
    {
      block: blockInput(block),
      propName,
      input,
      connectionId: connectionId ?? null,
      searchValue: searchValue ?? null,
      reactorConnectionId: reactorConnectionId ?? null,
      workflowId: workflowId ?? null,
    },
  );
  return data.workflowRuntime.blockOptions;
}

const operations = {
  getBlockForm,
  fetchPieceCatalog,
  fetchPieceActions,
  fetchPieceTriggers,
  searchPieces,
  fetchBlockOutputTree,
  fetchStepOutputTree,
  fetchConnections,
  checkConnection,
  fetchReactorAccess,
  fetchReactorAccessDenial,
  fetchOAuthRedirectUri,
  startOAuth,
  fetchOAuthAttempt,
  createSecret,
  rotateSecret,
  fetchSecretStat,
  fetchWebhookEndpoint,
  testTrigger,
  testCoreTrigger,
  cancelTriggerTest,
  testStep,
  blockResolutions,
  fetchRuns,
  fetchRunsPage,
  fetchRun,
  fetchWaitingRuns,
  fireWorkflow,
  rerunRun,
  resolveWaitpoint,
  cancelRun,
  loadBlockOptions,
};

type Operations = typeof operations;
type Bound<F> = F extends (t: Transport, ...args: infer A) => infer R
  ? (...args: A) => R
  : never;
type BoundOperations = { [K in keyof Operations]: Bound<Operations[K]> };

// Every workflow-runtime call, bound to one subgraph URL. Holds no cache.
export type RuntimeClient = Transport & BoundOperations;

export function createRuntimeClient(
  url: string,
  options: RuntimeClientOptions = {},
): RuntimeClient {
  const transport = createTransport(url, options);
  const bound = Object.fromEntries(
    Object.entries(operations).map(([name, operation]) => [
      name,
      (...args: unknown[]) =>
        (operation as (t: Transport, ...rest: unknown[]) => unknown)(
          transport,
          ...args,
        ),
    ]),
  ) as BoundOperations;
  return { ...transport, ...bound };
}
