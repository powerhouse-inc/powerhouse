import {
  type ActionCandidate,
  type ActionEvaluations,
  AuthEnforcementDisabledError,
  BatchJobFailedError,
  type BatchWriteHandle,
  type ChannelConfig,
  ChannelError,
  ChannelErrorSource,
  completesSignedDeletes,
  type ConnectionStateSnapshot,
  consolidateSyncOperations,
  type ConsistencyToken,
  type DeleteAuthorizer,
  type DocumentRelationship,
  DriveCollectionId,
  envelopesToSyncOperations,
  type ExecutionJobPlan,
  GQL_CHANNEL_TYPE,
  InvalidSignedDeleteError,
  isDriveAuthError,
  type IReactorReadClient,
  type IReactorWriteClient,
  type ISyncInspector,
  type ISyncManager,
  type JobInfo,
  JOB_NOT_FOUND_ERROR_NAME,
  JobStatus,
  type JwtHandler,
  type OperationFilter,
  type PagedResults,
  type PagingOptions,
  parseDriveUrl,
  type PropagationMode,
  type Remote as SyncRemote,
  type RemoteFilter,
  type RemoteSyncInspection,
  type SearchFilter,
  supportsPurgeRefusals,
  syncOperationErrorType,
  SyncOperation,
  type SyncScopeGate,
  type ViewFilter,
  type WriteReceipt,
} from "@powerhousedao/reactor";
import type {
  AuthSubject,
  DocumentModelModule,
  Operation,
  PeerManifest,
  PHDocument,
  ProtocolVersions,
} from "@powerhousedao/shared/document-model";
import { readPeerManifest } from "@powerhousedao/shared/document-model";
import { GraphQLError } from "graphql";

import {
  AuthEvaluationUnsupportedError,
  RefusalNotRecordedError,
} from "../errors.js";
import type { RequestClients } from "../request-clients.js";
import { isDriveContainerType } from "./constants.js";

/** The branch a mutation applies to when the caller names none. */
const DEFAULT_BRANCH = "main";

/**
 * Fields of the reactor subgraph's Query type that read write-side state, and
 * what each reads it through. A blanket "queries read the read half" rule is
 * wrong for exactly these, so they are bound here, by name, rather than left
 * to whatever the resolver happens to reach for:
 *
 * - `evaluateActions` decides on the write side's own log ("never through the
 *   write cache", by design), so it is handed `ctx.clients.write` although it
 *   runs in a query.
 * - `pollSyncEnvelopes`, `syncHolds` and `peerAgreement` serve peers from the
 *   operation index and the sync tables through the sync manager; they touch
 *   neither client. `remotes` reads the sync manager and its inspector, for
 *   an operator.
 * - `undoRedoTargets` resolves against the write side's operation log, as an
 *   undo does before it submits.
 * - `jobStatus` answers from the job tracker, which the read half exposes.
 *
 * `documentServed` is not one of them: it is the read gate over the read
 * models, like every other query.
 */
export const WRITE_SIDE_QUERIES = {
  evaluateActions: "write",
  undoRedoTargets: "write",
  pollSyncEnvelopes: "syncManager",
  syncHolds: "syncManager",
  peerAgreement: "syncManager",
  remotes: "syncManager",
  jobStatus: "read",
} as const satisfies Record<string, "write" | "read" | "syncManager">;

/** The `Query.<field>` coordinates handed the write client outside a mutation. */
export const WRITE_CLIENT_QUERIES: readonly string[] = Object.entries(
  WRITE_SIDE_QUERIES,
)
  .filter(([, binding]) => binding === "write")
  .map(([field]) => field);

/**
 * What a document-returning mutation reads back: the document its write
 * targeted, on a branch, and the token bounding the read. A write receipt is
 * one; a write through the reactor-drive facade, which waited for its jobs and
 * hands back no token, is one without a token.
 */
export type ReadBackTarget = {
  documentId: string;
  branch: string;
  token?: ConsistencyToken;
};

/**
 * Adds a document to a drive parent and returns what to read back once the
 * write is readable. `write.drives` picks the drive type's strategy.
 */
async function addFileToDrive(
  clients: RequestClients,
  driveId: string,
  document: PHDocument,
): Promise<ReadBackTarget> {
  const handle = await clients.write.drives.addFile(driveId, document);
  return handle.readable;
}

/** Removes a drive parent's node, waiting until the removal is readable. */
async function removeNodeFromDrive(
  clients: RequestClients,
  driveId: string,
  nodeId: string,
): Promise<WriteReceipt> {
  const handle = await clients.write.drives.removeNode(driveId, nodeId);
  return handle.readable;
}

/**
 * The write each returned document was read back for, keyed by the GraphQL
 * object a mutation hands out. Its `operations` field reads pinned to that
 * write (see `IReactorReadClient.getOperations`): a later write to the
 * document, such as a processor deleting it in reaction, would otherwise fail
 * the response of a write that succeeded.
 */
const readBacks = new WeakMap<object, ReadBackTarget>();

/** Marks `document`, a mutation's result, as the read-back of `target`. */
export function asReadBackOf<TDocument extends object>(
  document: TDocument,
  target: ReadBackTarget,
): TDocument {
  readBacks.set(document, target);
  return document;
}

/** The write `document` was read back for, when a mutation returned it. */
export function readBackOf(document: object): ReadBackTarget | undefined {
  return readBacks.get(document);
}

/**
 * A mutation's document read back on the read half, as the caller, bounded by
 * the write's token: `read.get(receipt.documentId, { subject, branch },
 * undefined, receipt.token)`. A caller who may write but not read gets it
 * stripped.
 */
export async function readAsCaller(
  read: IReactorReadClient,
  receipt: ReadBackTarget,
  subject: AuthSubject | undefined,
  branch?: string,
): Promise<PHDocument> {
  try {
    return await read.get(
      receipt.documentId,
      { subject, branch: branch ?? receipt.branch },
      undefined,
      receipt.token,
    );
  } catch (error) {
    throw new GraphQLError(
      `Failed to read the document back: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}

/** The wire form of a consistency token, as a query's `consistency` argument. */
export type ConsistencyTokenArg =
  | {
      version: number;
      createdAtUtcIso: string;
      coordinates: ReadonlyArray<{
        documentId: string;
        scope: string;
        branch: string;
        operationIndex: number;
      }>;
    }
  | null
  | undefined;

/** The token a read waits for, or none; only version 1 tokens exist. */
export function toConsistencyToken(
  input: ConsistencyTokenArg,
): ConsistencyToken | undefined {
  if (!input) {
    return undefined;
  }
  if (input.version !== 1) {
    throw new GraphQLError(
      `Unsupported consistency token version ${input.version}`,
      { extensions: { code: "BAD_USER_INPUT" } },
    );
  }
  return {
    version: 1,
    createdAtUtcIso: input.createdAtUtcIso,
    coordinates: input.coordinates.map((coordinate) => ({
      documentId: coordinate.documentId,
      scope: coordinate.scope,
      branch: coordinate.branch,
      operationIndex: coordinate.operationIndex,
    })),
  };
}

export const MAX_OPERATIONS_PER_ENVELOPE = 25;
export const MAX_OPERATIONS_PER_PAGE = 100;
import {
  fromInputMaybe,
  serializeOperationForGraphQL,
  toDocumentRelationshipResultPage,
  toGqlActionEvaluation,
  toDocumentModelResultPage,
  toGqlJobInfo,
  toSubmittableActions,
  toGqlPhDocument,
  toMutableArray,
  toOperationResultPage,
  toPhDocumentResultPage,
  toReactorPropagationMode,
  validateActions,
} from "./adapters.js";
import type {
  ActionEvaluations as GqlActionEvaluations,
  ActionInput,
  BatchExecutionResult as GqlBatchExecutionResult,
  DocumentModelResultPage,
  DocumentRelationshipResultPage,
  ExecutionJobInput,
  JobInfo as GqlJobInfo,
  PropagationMode as GqlPropagationMode,
  PhDocumentResultPage,
  ReactorOperationResultPage,
} from "./gen/graphql.js";

/**
 * The defaults `create` gives a new document; the parent must already be
 * gated. A request without `documentType` predates it and gets the host's
 * selection unfitted.
 */
export async function createDefaults(
  read: IReactorReadClient,
  parentIdOrSlug: string | undefined,
  documentType: string | undefined,
): Promise<{ signaturePolicy: string; protocolVersions: ProtocolVersions }> {
  const [signaturePolicy, protocolVersions] = await Promise.all([
    read.getCreateSignaturePolicy(),
    read.getCreateProtocolVersions({
      documentType,
      parentIdentifier: parentIdOrSlug,
    }),
  ]);
  return { signaturePolicy, protocolVersions };
}

/** Read-gated by the client: a scope the subject may not read has none. */
export async function undoRedoTargets(
  write: Pick<IReactorWriteClient, "undoRedoTargets">,
  args: {
    documentIdOrSlug: string;
    scope?: string | null;
    branch?: string | null;
  },
  subject?: AuthSubject,
): Promise<{ undoTarget: string | null; redoTarget: string | null }> {
  const targets = await write.undoRedoTargets(
    args.documentIdOrSlug,
    fromInputMaybe(args.scope) ?? undefined,
    { branch: fromInputMaybe(args.branch) ?? undefined, subject },
  );
  return {
    undoTarget: targets.undoTarget ?? null,
    redoTarget: targets.redoTarget ?? null,
  };
}

export async function documentModels(
  read: IReactorReadClient,
  args: {
    namespace?: string | null;
    paging?: {
      cursor?: string | null;
      limit?: number | null;
    } | null;
  },
): Promise<DocumentModelResultPage> {
  const namespace = fromInputMaybe(args.namespace);

  let paging: PagingOptions | undefined;
  if (args.paging) {
    const cursor = fromInputMaybe(args.paging.cursor);
    const limit = fromInputMaybe(args.paging.limit);
    if (cursor || limit) {
      paging = {
        cursor: cursor || "",
        limit: limit || 10,
      };
    }
  }

  let result: PagedResults<DocumentModelModule>;
  try {
    result = await read.getDocumentModelModules(namespace, paging);
  } catch (error) {
    throw new GraphQLError(
      `Failed to fetch document models: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }

  try {
    return toDocumentModelResultPage(result);
  } catch (error) {
    throw new GraphQLError(
      `Failed to convert document models to GraphQL: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}

export async function document(
  read: IReactorReadClient,
  args: {
    idOrSlug: string;
    view?: {
      branch?: string | null;
      scopes?: readonly string[] | null;
    } | null;
    consistency?: ConsistencyTokenArg;
  },
  subject?: AuthSubject,
): Promise<{
  document: ReturnType<typeof toGqlPhDocument>;
  childIds: string[];
}> {
  let view: ViewFilter | undefined = subject ? { subject } : undefined;
  if (args.view) {
    view = {
      subject,
      branch: fromInputMaybe(args.view.branch),
      scopes: toMutableArray(fromInputMaybe(args.view.scopes)),
    };
  }

  const token = toConsistencyToken(args.consistency);
  let result: PHDocument;
  try {
    result = await read.get(args.idOrSlug, view, undefined, token);
  } catch (error) {
    throw new GraphQLError(
      `Failed to fetch document: ${error instanceof Error ? error.message : "Unknown error"}`,
      notFoundExtensions(error),
    );
  }

  let children: PagedResults<PHDocument>;
  try {
    children = await read.getOutgoingRelationships(
      args.idOrSlug,
      "child",
      view,
      undefined,
      undefined,
      token,
    );
  } catch (error) {
    throw new GraphQLError(
      `Failed to fetch children: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }

  try {
    return {
      document: toGqlPhDocument(result),
      childIds: children.results.map((child) => child.header.id),
    };
  } catch (error) {
    throw new GraphQLError(
      `Failed to convert document to GraphQL: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}

export async function documentOutgoingRelationships(
  read: IReactorReadClient,
  args: {
    sourceIdOrSlug: string;
    relationshipType: string;
    view?: {
      branch?: string | null;
      scopes?: readonly string[] | null;
    } | null;
    paging?: {
      cursor?: string | null;
      limit?: number | null;
    } | null;
    consistency?: ConsistencyTokenArg;
  },
  subject?: AuthSubject,
): Promise<PhDocumentResultPage> {
  let view: ViewFilter | undefined = subject ? { subject } : undefined;
  if (args.view) {
    view = {
      subject,
      branch: fromInputMaybe(args.view.branch),
      scopes: toMutableArray(fromInputMaybe(args.view.scopes)),
    };
  }

  let paging: PagingOptions | undefined;
  if (args.paging) {
    const cursor = fromInputMaybe(args.paging.cursor);
    const limit = fromInputMaybe(args.paging.limit);
    if (cursor || limit) {
      paging = {
        cursor: cursor || "",
        limit: limit || 10,
      };
    }
  }

  let result: PagedResults<PHDocument>;
  try {
    result = await read.getOutgoingRelationships(
      args.sourceIdOrSlug,
      args.relationshipType,
      view,
      paging,
      undefined,
      toConsistencyToken(args.consistency),
    );
  } catch (error) {
    throw new GraphQLError(
      `Failed to fetch outgoing relationships: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }

  try {
    return toPhDocumentResultPage(result);
  } catch (error) {
    throw new GraphQLError(
      `Failed to convert outgoing relationships to GraphQL: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}

export async function documentIncomingRelationships(
  read: IReactorReadClient,
  args: {
    targetIdOrSlug: string;
    relationshipType: string;
    view?: {
      branch?: string | null;
      scopes?: readonly string[] | null;
    } | null;
    paging?: {
      cursor?: string | null;
      limit?: number | null;
    } | null;
    consistency?: ConsistencyTokenArg;
  },
  subject?: AuthSubject,
): Promise<PhDocumentResultPage> {
  let view: ViewFilter | undefined = subject ? { subject } : undefined;
  if (args.view) {
    view = {
      subject,
      branch: fromInputMaybe(args.view.branch),
      scopes: toMutableArray(fromInputMaybe(args.view.scopes)),
    };
  }

  let paging: PagingOptions | undefined;
  if (args.paging) {
    const cursor = fromInputMaybe(args.paging.cursor);
    const limit = fromInputMaybe(args.paging.limit);
    if (cursor || limit) {
      paging = {
        cursor: cursor || "",
        limit: limit || 10,
      };
    }
  }

  let result: PagedResults<PHDocument>;
  try {
    result = await read.getIncomingRelationships(
      args.targetIdOrSlug,
      args.relationshipType,
      view,
      paging,
      undefined,
      toConsistencyToken(args.consistency),
    );
  } catch (error) {
    throw new GraphQLError(
      `Failed to fetch incoming relationships: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }

  try {
    return toPhDocumentResultPage(result);
  } catch (error) {
    throw new GraphQLError(
      `Failed to convert incoming relationships to GraphQL: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}

export async function documentOutgoingRelationshipEdges(
  read: IReactorReadClient,
  args: {
    sourceIdOrSlug: string;
    relationshipType?: string | null;
    view?: {
      branch?: string | null;
      scopes?: readonly string[] | null;
    } | null;
    paging?: {
      cursor?: string | null;
      limit?: number | null;
    } | null;
    consistency?: ConsistencyTokenArg;
  },
  subject?: AuthSubject,
): Promise<DocumentRelationshipResultPage> {
  const view = toRelationshipViewFilter(args.view, subject);
  const paging = toRelationshipPagingOptions(args.paging);

  let result: PagedResults<DocumentRelationship>;
  try {
    result = await read.getOutgoingRelationshipEdges(
      args.sourceIdOrSlug,
      fromInputMaybe(args.relationshipType),
      view,
      paging,
      undefined,
      toConsistencyToken(args.consistency),
    );
  } catch (error) {
    throw new GraphQLError(
      `Failed to fetch outgoing relationship edges: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }

  try {
    return toDocumentRelationshipResultPage(result);
  } catch (error) {
    throw new GraphQLError(
      `Failed to convert outgoing relationship edges to GraphQL: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}

export async function documentIncomingRelationshipEdges(
  read: IReactorReadClient,
  args: {
    targetIdOrSlug: string;
    relationshipType?: string | null;
    view?: {
      branch?: string | null;
      scopes?: readonly string[] | null;
    } | null;
    paging?: {
      cursor?: string | null;
      limit?: number | null;
    } | null;
    consistency?: ConsistencyTokenArg;
  },
  subject?: AuthSubject,
): Promise<DocumentRelationshipResultPage> {
  const view = toRelationshipViewFilter(args.view, subject);
  const paging = toRelationshipPagingOptions(args.paging);

  let result: PagedResults<DocumentRelationship>;
  try {
    result = await read.getIncomingRelationshipEdges(
      args.targetIdOrSlug,
      fromInputMaybe(args.relationshipType),
      view,
      paging,
      undefined,
      toConsistencyToken(args.consistency),
    );
  } catch (error) {
    throw new GraphQLError(
      `Failed to fetch incoming relationship edges: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }

  try {
    return toDocumentRelationshipResultPage(result);
  } catch (error) {
    throw new GraphQLError(
      `Failed to convert incoming relationship edges to GraphQL: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}

function toRelationshipViewFilter(
  input:
    | {
        branch?: string | null;
        scopes?: readonly string[] | null;
      }
    | null
    | undefined,
  subject?: AuthSubject,
): ViewFilter | undefined {
  if (!input) {
    return subject ? { subject } : undefined;
  }

  return {
    subject,
    branch: fromInputMaybe(input.branch),
    scopes: toMutableArray(fromInputMaybe(input.scopes)),
  };
}

function toRelationshipPagingOptions(
  input:
    | {
        cursor?: string | null;
        limit?: number | null;
      }
    | null
    | undefined,
): PagingOptions | undefined {
  if (!input) {
    return undefined;
  }

  const cursor = fromInputMaybe(input.cursor);
  const limit = fromInputMaybe(input.limit);
  if (!cursor && !limit) {
    return undefined;
  }

  return { cursor: cursor || "", limit: limit || 10 };
}

export async function findDocuments(
  read: IReactorReadClient,
  args: {
    search: {
      type?: string | null;
      parentId?: string | null;
    };
    view?: {
      branch?: string | null;
      scopes?: readonly string[] | null;
    } | null;
    paging?: {
      cursor?: string | null;
      limit?: number | null;
    } | null;
    consistency?: ConsistencyTokenArg;
  },
  subject?: AuthSubject,
): Promise<PhDocumentResultPage> {
  let view: ViewFilter | undefined = subject ? { subject } : undefined;
  if (args.view) {
    view = {
      subject,
      branch: fromInputMaybe(args.view.branch),
      scopes: toMutableArray(fromInputMaybe(args.view.scopes)),
    };
  }

  let paging: PagingOptions | undefined;
  if (args.paging) {
    const cursor = fromInputMaybe(args.paging.cursor);
    const limit = fromInputMaybe(args.paging.limit);
    if (cursor || limit) {
      paging = {
        cursor: cursor || "",
        limit: limit || 10,
      };
    }
  }

  const search: SearchFilter = {
    type: fromInputMaybe(args.search.type),
    parentId: fromInputMaybe(args.search.parentId),
  };

  let result: PagedResults<PHDocument>;
  try {
    result = await read.find(
      search,
      view,
      paging,
      undefined,
      toConsistencyToken(args.consistency),
    );
  } catch (error) {
    throw new GraphQLError(
      `Failed to find documents: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }

  try {
    return toPhDocumentResultPage(result);
  } catch (error) {
    throw new GraphQLError(
      `Failed to convert documents to GraphQL: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}

/**
 * The answer for a job the caller may not see, shaped as the reactor answers
 * an unknown one so that the two cannot be told apart.
 */
function unknownJob(jobId: string): JobInfo {
  const now = new Date().toISOString();
  return {
    id: jobId,
    documentId: "",
    status: JobStatus.FAILED,
    createdAtUtcIso: now,
    completedAtUtcIso: now,
    error: {
      name: JOB_NOT_FOUND_ERROR_NAME,
      message: "Job not found",
      stack: "",
    },
    consistencyToken: { version: 1, createdAtUtcIso: now, coordinates: [] },
    meta: { batchId: jobId, batchJobIds: [jobId] },
  };
}

export async function jobStatus(
  read: Pick<IReactorReadClient, "getJobStatus">,
  args: {
    jobId: string;
  },
  serves: (documentId: string) => Promise<boolean>,
  readable: (documentId: string) => Promise<boolean> = serves,
): Promise<GqlJobInfo> {
  let result: JobInfo;
  try {
    result = await read.getJobStatus(args.jobId);
  } catch (error) {
    throw new GraphQLError(
      `Failed to fetch job status: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
  // A deleted document is served to no one, and a job that deleted its own is
  // not an unknown one: its caller is waiting on this answer.
  if (!result.deletedDocument && !(await serves(result.documentId))) {
    result = unknownJob(args.jobId);
  }

  // A coordinate names a document the job wrote to, such as a parent it linked.
  const coordinates = [];
  for (const coordinate of result.consistencyToken.coordinates) {
    if (await readable(coordinate.documentId)) {
      coordinates.push(coordinate);
    }
  }
  result = {
    ...result,
    consistencyToken: { ...result.consistencyToken, coordinates },
  };

  try {
    return toGqlJobInfo(result);
  } catch (error) {
    throw new GraphQLError(
      `Failed to convert job status to GraphQL: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}

export async function documentOperations(
  read: IReactorReadClient,
  args: {
    filter: {
      documentIdOrSlug: string;
      branch?: string | null;
      scopes?: readonly string[] | null;
      actionTypes?: readonly string[] | null;
      sinceRevision?: number | null;
      timestampFrom?: string | null;
      timestampTo?: string | null;
    };
    paging?: {
      cursor?: string | null;
      limit?: number | null;
    } | null;
  },
  subject?: AuthSubject,
  consistencyToken?: ConsistencyToken,
): Promise<ReactorOperationResultPage> {
  let view: ViewFilter | undefined = subject ? { subject } : undefined;
  const branch = fromInputMaybe(args.filter.branch);
  const scopes = toMutableArray(fromInputMaybe(args.filter.scopes));
  if (branch || scopes) {
    view = { subject, branch, scopes };
  }

  const actionTypes = toMutableArray(fromInputMaybe(args.filter.actionTypes));
  const sinceRevision = fromInputMaybe(args.filter.sinceRevision);
  const timestampFrom = fromInputMaybe(args.filter.timestampFrom);
  const timestampTo = fromInputMaybe(args.filter.timestampTo);

  let operationFilter: OperationFilter | undefined;
  if (
    (actionTypes && actionTypes.length > 0) ||
    sinceRevision !== undefined ||
    timestampFrom ||
    timestampTo
  ) {
    operationFilter = {
      actionTypes:
        actionTypes && actionTypes.length > 0 ? actionTypes : undefined,
      sinceRevision,
      timestampFrom: timestampFrom || undefined,
      timestampTo: timestampTo || undefined,
    };
  }

  let paging: PagingOptions | undefined;
  if (args.paging) {
    const cursor = fromInputMaybe(args.paging.cursor);
    const limit = fromInputMaybe(args.paging.limit);
    if (cursor || limit) {
      paging = {
        cursor: cursor || "",
        limit: limit || 100,
      };
    }
  }

  let result: PagedResults<Operation>;
  try {
    result = await read.getOperations(
      args.filter.documentIdOrSlug,
      view,
      operationFilter,
      paging,
      undefined,
      consistencyToken,
    );
  } catch (error) {
    throw new GraphQLError(
      `Failed to fetch document operations: ${error instanceof Error ? error.message : "Unknown error"}`,
      notFoundExtensions(error),
    );
  }

  try {
    return toOperationResultPage(result);
  } catch (error) {
    throw new GraphQLError(
      `Failed to convert operations to GraphQL: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}

/**
 * Predicts the admission verdict for each candidate operation, deciding against
 * the document policy through the reactor's own decision model.
 *
 * The subject is supplied by the subgraph from the authenticated request, never
 * by the caller: answering for an arbitrary subject would disclose what a policy
 * grants somebody else. It carries the caller's address and the app key their
 * token authenticated with, which is the same pair a signed action presents, so
 * a grant naming either matches here exactly as it would at admission.
 *
 * A reactor without authEnforcement raises the named error, which becomes an
 * "unsupported" code rather than a denial.
 */
export async function evaluateActions(
  write: Pick<IReactorWriteClient, "evaluateActions">,
  args: {
    documentIdOrSlug: string;
    branch?: string | null;
    candidates: ReadonlyArray<{
      scope: string;
      type: string;
      input?: unknown;
    }>;
  },
  subject?: AuthSubject,
): Promise<GqlActionEvaluations> {
  const branch = fromInputMaybe(args.branch) ?? "main";
  const candidates: ActionCandidate[] = args.candidates.map((candidate) => ({
    scope: candidate.scope,
    type: candidate.type,
    input: fromInputMaybe(candidate.input),
  }));

  let result: ActionEvaluations;
  try {
    result = await write.evaluateActions(
      args.documentIdOrSlug,
      branch,
      candidates,
      subject,
    );
  } catch (error) {
    if (AuthEnforcementDisabledError.isError(error)) {
      throw new AuthEvaluationUnsupportedError();
    }
    throw new GraphQLError(
      `Failed to evaluate actions: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }

  return {
    evaluations: result.evaluations.map(toGqlActionEvaluation),
    allAllowed: result.allAllowed,
    anyAllowed: result.anyAllowed,
    allDenied: result.allDenied,
    anyDenied: result.anyDenied,
  };
}

const isDocumentNotFound = (error: unknown) =>
  error instanceof Error && error.name === "DocumentNotFoundError";

/** A missing document is an answer, not a failure: its GraphQL error says NOT_FOUND. */
function notFoundExtensions(
  error: unknown,
): { extensions: { code: string } } | undefined {
  return isDocumentNotFound(error)
    ? { extensions: { code: "NOT_FOUND" } }
    : undefined;
}

/** Whether a resolver failed because the document does not exist (NOT_FOUND or the reactor's error). */
export function isNotFoundError(error: unknown): boolean {
  if (isDocumentNotFound(error)) return true;
  return error instanceof GraphQLError && error.extensions.code === "NOT_FOUND";
}

/** Refuses a slug another document holds: the reactor would move it to the new one. */
async function assertSlugAvailable(
  read: IReactorReadClient,
  slug: string | undefined,
  documentId?: string,
): Promise<void> {
  if (!slug || slug === documentId) return;
  let holder: string;
  try {
    const id = await read.resolveIdOrSlug(slug);
    if (id === documentId) return;
    holder = `document ${id}`;
  } catch (error) {
    if (isDocumentNotFound(error)) return;
    // Ambiguous: it is one document's id and another's slug.
    holder = "two documents";
  }
  throw new GraphQLError(
    `The slug "${slug}" is taken by ${holder}; choose another.`,
  );
}

/**
 * Refuses an id some document already holds, a soft-deleted one included. A
 * create under a parent links the parent to the id in a job of its own, which
 * runs even when the create fails, so an id that is taken would link the
 * document that holds it. Asked on the write half: it is not filtered by the
 * caller, who must not get an id past this because they cannot read its
 * document, and it is ahead of the read models.
 */
export async function assertIdAvailable(
  write: Pick<IReactorWriteClient, "isDocumentIdTaken">,
  documentId: string | undefined,
): Promise<void> {
  if (!documentId) return;
  if (!(await write.isDocumentIdTaken(documentId))) return;
  throw new GraphQLError(
    `A document with id "${documentId}" already exists; choose another.`,
  );
}

export async function createDocument(
  clients: RequestClients,
  args: {
    document: unknown;
    parentIdOrSlug?: string | null;
  },
  subject?: AuthSubject,
): Promise<ReturnType<typeof toGqlPhDocument>> {
  // Validate that document is a PHDocument
  if (!args.document || typeof args.document !== "object") {
    throw new GraphQLError("Invalid document: must be an object");
  }

  const document = args.document as PHDocument;

  // Validate required fields
  if (!document.header || typeof document.header !== "object") {
    throw new GraphQLError("Invalid document: missing or invalid header");
  }

  const parentIdOrSlug = fromInputMaybe(args.parentIdOrSlug);
  await assertSlugAvailable(
    clients.read,
    document.header.slug,
    document.header.id,
  );
  await assertIdAvailable(clients.write, document.header.id);

  let receipt: ReadBackTarget;
  try {
    if (parentIdOrSlug) {
      const parent = await clients.read.get(
        parentIdOrSlug,
        subject && { subject },
      );
      if (isDriveContainerType(parent.header.documentType)) {
        receipt = await addFileToDrive(clients, parent.header.id, document);
      } else {
        const handle = await clients.write.create(document, parentIdOrSlug);
        receipt = await handle.readable;
      }
    } else {
      const handle = await clients.write.create(document);
      receipt = await handle.readable;
    }
  } catch (error) {
    throw new GraphQLError(
      `Failed to create document: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }

  const result = await readAsCaller(clients.read, receipt, subject);

  try {
    return asReadBackOf(toGqlPhDocument(result), receipt);
  } catch (error) {
    throw new GraphQLError(
      `Failed to convert created document to GraphQL: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}

export async function createEmptyDocument(
  clients: RequestClients,
  args: {
    documentType: string;
    parentIdOrSlug?: string | null;
    name?: string | null;
  },
  subject?: AuthSubject,
): Promise<ReturnType<typeof toGqlPhDocument>> {
  const parentIdOrSlug = fromInputMaybe(args.parentIdOrSlug);
  const name = fromInputMaybe(args.name);

  let receipt: ReadBackTarget;
  try {
    if (parentIdOrSlug) {
      const parent = await clients.read.get(
        parentIdOrSlug,
        subject && { subject },
      );
      if (isDriveContainerType(parent.header.documentType)) {
        const document = await clients.read.newDocument(args.documentType, {
          parentIdentifier: parent.header.id,
          name: name || undefined,
        });
        receipt = await addFileToDrive(clients, parent.header.id, document);
      } else {
        const handle = await clients.write.createEmpty(args.documentType, {
          parentIdentifier: parentIdOrSlug,
        });
        receipt = await handle.readable;
      }
    } else {
      const handle = await clients.write.createEmpty(args.documentType, {});
      receipt = await handle.readable;
    }
  } catch (error) {
    throw new GraphQLError(
      `Failed to create empty document: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }

  const result = await readAsCaller(clients.read, receipt, subject);

  try {
    return asReadBackOf(toGqlPhDocument(result), receipt);
  } catch (error) {
    throw new GraphQLError(
      `Failed to convert created document to GraphQL: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}

export async function createDocumentWithInitialState(
  clients: RequestClients,
  args: {
    documentType: string;
    parentIdOrSlug?: string | null;
    name?: string | null;
    slug?: string | null;
    preferredEditor?: string | null;
    initialState: Record<string, Record<string, unknown>>;
  },
  subject?: AuthSubject,
): Promise<ReturnType<typeof toGqlPhDocument>> {
  const parentIdOrSlug = fromInputMaybe(args.parentIdOrSlug);
  const name = fromInputMaybe(args.name);
  const slug = fromInputMaybe(args.slug);
  const preferredEditor = fromInputMaybe(args.preferredEditor);

  let module: DocumentModelModule;
  try {
    module = await clients.read.getDocumentModelModule(args.documentType);
  } catch (error) {
    throw new GraphQLError(
      `Document model not found for type ${args.documentType}: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }

  const document = await clients.read.newDocument(args.documentType, {
    parentIdentifier: parentIdOrSlug ?? undefined,
  });

  // Only merge specification-defined scopes (e.g., global, local).
  // Protected scopes like "auth" and "document" are excluded.
  const allowedScopes = new Set(
    Object.keys(module.documentModel.global.specifications.at(-1)?.state ?? {}),
  );
  const state = document.state as Record<string, Record<string, unknown>>;
  for (const [scope, scopeState] of Object.entries(args.initialState)) {
    if (allowedScopes.has(scope) && scope in state) {
      state[scope] = { ...state[scope], ...scopeState };
    }
  }

  if (name) {
    document.header.name = name;
  }
  if (slug) {
    await assertSlugAvailable(clients.read, slug);
    document.header.slug = slug;
  }
  if (preferredEditor) {
    document.header.meta = { ...document.header.meta, preferredEditor };
  }

  let receipt: ReadBackTarget;
  if (parentIdOrSlug) {
    let parent: PHDocument;
    try {
      parent = await clients.read.get(parentIdOrSlug, subject && { subject });
    } catch (error) {
      throw new GraphQLError(
        `Parent document not found: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
    }

    if (isDriveContainerType(parent.header.documentType)) {
      try {
        receipt = await addFileToDrive(clients, parent.header.id, document);
      } catch (error) {
        throw new GraphQLError(
          `Failed to create document in drive: ${error instanceof Error ? error.message : "Unknown error"}`,
        );
      }
    } else {
      try {
        const handle = await clients.write.create(document, parentIdOrSlug);
        receipt = await handle.readable;
      } catch (error) {
        throw new GraphQLError(
          `Failed to create document with parent: ${error instanceof Error ? error.message : "Unknown error"}`,
        );
      }
    }
  } else {
    try {
      const handle = await clients.write.create(document);
      receipt = await handle.readable;
    } catch (error) {
      throw new GraphQLError(
        `Failed to create document: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
    }
  }

  const result = await readAsCaller(clients.read, receipt, subject);

  try {
    return asReadBackOf(toGqlPhDocument(result), receipt);
  } catch (error) {
    throw new GraphQLError(
      `Failed to convert created document to GraphQL: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}

/**
 * Applies actions to a document and waits for the result: the write half
 * submits, the read half reads the document back with the write's token.
 *
 * The wire form of `IReactorClient.execute`, and named for it. Takes the actions
 * already coerced against `ActionInput`, so the only conversion left is the one
 * the schema cannot express: a signature travels as one string, and verification
 * reads it as the tuple it was.
 *
 * A rejected action does not throw here, unlike a per-model mutation: the
 * call takes several actions, so it returns the document, and
 * `executeBatch` or `jobStatus { result }` report each outcome.
 */
export async function execute(
  clients: RequestClients,
  args: {
    documentIdOrSlug: string;
    actions: readonly ActionInput[];
    branch?: string | null;
  },
  subject?: AuthSubject,
): Promise<ReturnType<typeof toGqlPhDocument>> {
  const actions = toSubmittableActions(args.actions);
  const branch = fromInputMaybe(args.branch) ?? DEFAULT_BRANCH;

  let receipt: WriteReceipt;
  try {
    const handle = await clients.write.execute(
      args.documentIdOrSlug,
      branch,
      actions,
    );
    receipt = await handle.readable;
  } catch (error) {
    throw new GraphQLError(
      `Failed to execute actions: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
  const result = await readAsCaller(clients.read, receipt, subject, branch);

  try {
    return asReadBackOf(toGqlPhDocument(result), receipt);
  } catch (error) {
    throw new GraphQLError(
      `Failed to convert executed document to GraphQL: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}

/**
 * Submits actions to a document and returns the job that will apply them.
 *
 * Returns the job rather than only its id, matching
 * `IReactorClient.executeAsync`. A job handed back from a submission has no
 * result yet, which is why `JobInfo.result` is nullable.
 */
export async function executeAsync(
  clients: RequestClients,
  args: {
    documentIdOrSlug: string;
    actions: readonly ActionInput[];
    branch?: string | null;
  },
  read: Pick<IReactorReadClient, "getJobStatus"> = clients.read,
): Promise<GqlJobInfo> {
  const actions = toSubmittableActions(args.actions);
  const branch = fromInputMaybe(args.branch) ?? DEFAULT_BRANCH;

  let jobId: string;
  try {
    const handle = await clients.write.execute(
      args.documentIdOrSlug,
      branch,
      actions,
    );
    jobId = handle.jobId;
  } catch (error) {
    throw new GraphQLError(
      `Failed to submit actions: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }

  let job: JobInfo;
  try {
    job = await read.getJobStatus(jobId);
  } catch (error) {
    throw new GraphQLError(
      `Failed to read the submitted job: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }

  return toGqlJobInfo(job);
}

/** The document a batch creates, and the documents it links the new one under. */
export type BatchCreation = {
  documentId: string;
  documentType: string;
  linkedFrom: string[];
};

/** Authorized as a create, so only createDocument's own shape is accepted. */
export function batchCreationOf(
  jobs: readonly ExecutionJobInput[],
): BatchCreation | undefined {
  const creating = jobs.filter((job) =>
    job.actions.some((action) => action.type === "CREATE_DOCUMENT"),
  );
  if (creating.length === 0) {
    return undefined;
  }
  if (jobs.length > 1) {
    throw new GraphQLError(
      "A job that creates a document must be the only job in its batch",
    );
  }

  const [job] = creating;
  const [first, ...rest] = job.actions;
  if (first.type !== "CREATE_DOCUMENT") {
    throw new GraphQLError(
      "CREATE_DOCUMENT must be the first action of its job",
    );
  }

  const input = first.input as { documentId?: unknown; model?: unknown };
  if (typeof input.documentId !== "string" || typeof input.model !== "string") {
    throw new GraphQLError(
      "CREATE_DOCUMENT input needs a documentId and model",
    );
  }
  const newId = input.documentId;
  if (newId !== job.documentIdOrSlug) {
    throw new GraphQLError(
      `CREATE_DOCUMENT names "${newId}" but its job targets "${job.documentIdOrSlug}"`,
    );
  }

  const linkedFrom = new Set<string>();
  for (const action of rest) {
    const actionInput = action.input as Record<string, unknown>;
    if (
      action.type === "UPGRADE_DOCUMENT" &&
      actionInput.documentId === newId
    ) {
      continue;
    }
    if (
      action.type === "ADD_RELATIONSHIP" &&
      actionInput.targetId === newId &&
      typeof actionInput.sourceId === "string" &&
      actionInput.sourceId !== newId
    ) {
      linkedFrom.add(actionInput.sourceId);
      continue;
    }
    throw new GraphQLError(
      `A create job may only upgrade the new document and link it under parents; ${action.type} is not allowed`,
    );
  }

  return {
    documentId: input.documentId,
    documentType: input.model,
    linkedFrom: [...linkedFrom],
  };
}

/**
 * Runs multiple mutation jobs in dependency order, waits for every one to
 * settle, and returns each job's final state keyed by plan key.
 *
 * Not atomic: each job commits on its own and a failed job still releases its
 * dependents, so a failure is reported per job as a FAILED entry rather than a
 * thrown error, which would lose what did commit.
 */
export async function executeBatch(
  write: Pick<IReactorWriteClient, "executeBatch">,
  args: {
    jobs: readonly ExecutionJobInput[];
  },
): Promise<GqlBatchExecutionResult> {
  const jobs: ExecutionJobPlan[] = args.jobs.map((job) => ({
    key: job.key,
    documentId: job.documentIdOrSlug,
    scope: job.scope,
    branch: fromInputMaybe(job.branch) ?? DEFAULT_BRANCH,
    actions: toSubmittableActions(job.actions),
    dependsOn: [...job.dependsOn],
  }));

  const settled = await settleBatch(write, jobs);

  try {
    return {
      jobs: jobs.map((job) => {
        if (!Object.hasOwn(settled, job.key)) {
          throw new Error(`no job came back for plan key "${job.key}"`);
        }
        return { key: job.key, job: toGqlJobInfo(settled[job.key]) };
      }),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    throw new GraphQLError(
      `Failed to convert batch result to GraphQL: ${message}`,
    );
  }
}

/**
 * Submits the batch and waits for every job to settle, handing back each job's
 * final state by plan key: from the receipts when all reached READ_READY, from
 * the failure when one FAILED (which carries every job's state).
 */
async function settleBatch(
  write: Pick<IReactorWriteClient, "executeBatch">,
  jobs: ExecutionJobPlan[],
): Promise<Record<string, JobInfo>> {
  const failed = (error: unknown): never => {
    const message = error instanceof Error ? error.message : "Unknown error";
    throw new GraphQLError(
      `Failed to execute batch: ${message}. Jobs dispatched before the failure may have committed.`,
    );
  };

  let batch: BatchWriteHandle;
  try {
    batch = await write.executeBatch({ jobs });
  } catch (error) {
    if (BatchJobFailedError.isError(error)) return error.jobs;
    return failed(error);
  }

  let receipts: Record<string, WriteReceipt>;
  try {
    receipts = await batch.readable;
  } catch (error) {
    if (BatchJobFailedError.isError(error)) return error.jobs;
    return failed(error);
  }

  const settled: Record<string, JobInfo> = {};
  for (const job of jobs) {
    if (!Object.hasOwn(receipts, job.key)) {
      throw new GraphQLError(
        `Batch result is missing plan key "${job.key}"; the reactor returned jobs for [${Object.keys(receipts).join(", ")}]`,
      );
    }
    settled[job.key] = receipts[job.key].job;
  }
  return settled;
}

/**
 * Like {@link execute}, a rejected action does not throw: the document is
 * returned, and `jobStatus { result }` reports each outcome.
 */
export async function mutateDocument(
  clients: RequestClients,
  args: {
    documentIdentifier: string;
    actions: readonly unknown[];
    view?: {
      branch?: string | null;
      scopes?: readonly string[] | null;
    } | null;
  },
  subject?: AuthSubject,
): Promise<ReturnType<typeof toGqlPhDocument>> {
  // Validate actions
  let validatedActions;
  try {
    validatedActions = validateActions(args.actions);
  } catch (error) {
    if (error instanceof GraphQLError) {
      throw error;
    }
    throw new GraphQLError(
      `Action validation failed: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }

  // Extract branch from view filter (default to "main")
  const branch = args.view?.branch ?? "main";

  let receipt: WriteReceipt;
  try {
    const handle = await clients.write.execute(
      args.documentIdentifier,
      branch,
      validatedActions,
    );
    receipt = await handle.readable;
  } catch (error) {
    throw new GraphQLError(
      `Failed to mutate document: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
  const result = await readAsCaller(clients.read, receipt, subject, branch);

  try {
    return asReadBackOf(toGqlPhDocument(result), receipt);
  } catch (error) {
    throw new GraphQLError(
      `Failed to convert mutated document to GraphQL: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}

export async function mutateDocumentAsync(
  write: Pick<IReactorWriteClient, "execute">,
  args: {
    documentIdentifier: string;
    actions: readonly unknown[];
    view?: {
      branch?: string | null;
      scopes?: readonly string[] | null;
    } | null;
  },
): Promise<string> {
  // Validate actions
  let validatedActions;
  try {
    validatedActions = validateActions(args.actions);
  } catch (error) {
    if (error instanceof GraphQLError) {
      throw error;
    }
    throw new GraphQLError(
      `Action validation failed: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }

  // Extract branch from view filter (default to "main")
  const branch = args.view?.branch ?? "main";

  try {
    const handle = await write.execute(
      args.documentIdentifier,
      branch,
      validatedActions,
    );
    return handle.jobId;
  } catch (error) {
    throw new GraphQLError(
      `Failed to submit document mutation: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}

export async function renameDocument(
  clients: RequestClients,
  args: {
    documentIdOrSlug: string;
    name: string;
    branch?: string | null;
  },
  signal?: AbortSignal,
  subject?: AuthSubject,
): Promise<ReturnType<typeof toGqlPhDocument>> {
  const branch = fromInputMaybe(args.branch);

  let receipt: WriteReceipt;
  try {
    const handle = await clients.write.rename(
      args.documentIdOrSlug,
      args.name,
      branch,
      signal,
    );
    receipt = await handle.readable;
  } catch (error) {
    throw new GraphQLError(
      `Failed to rename document: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }

  const result = await readAsCaller(clients.read, receipt, subject, branch);

  try {
    return asReadBackOf(toGqlPhDocument(result), receipt);
  } catch (error) {
    throw new GraphQLError(
      `Failed to convert renamed document to GraphQL: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}

export async function setPreferredEditor(
  clients: RequestClients,
  args: {
    documentIdOrSlug: string;
    preferredEditor?: string | null;
    branch?: string | null;
  },
  signal?: AbortSignal,
  subject?: AuthSubject,
): Promise<ReturnType<typeof toGqlPhDocument>> {
  const branch = fromInputMaybe(args.branch);
  const preferredEditor = fromInputMaybe(args.preferredEditor) ?? null;

  let receipt: WriteReceipt;
  try {
    const handle = await clients.write.setPreferredEditor(
      args.documentIdOrSlug,
      preferredEditor,
      branch,
      signal,
    );
    receipt = await handle.readable;
  } catch (error) {
    throw new GraphQLError(
      `Failed to set preferred editor: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }

  const result = await readAsCaller(clients.read, receipt, subject, branch);

  try {
    return asReadBackOf(toGqlPhDocument(result), receipt);
  } catch (error) {
    throw new GraphQLError(
      `Failed to convert updated document to GraphQL: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}

export async function addRelationship(
  clients: RequestClients,
  args: {
    sourceIdOrSlug: string;
    targetIdOrSlug: string;
    relationshipType: string;
    metadata?: Record<string, unknown> | null;
    branch?: string | null;
  },
  subject?: AuthSubject,
): Promise<ReturnType<typeof toGqlPhDocument>> {
  const branch = fromInputMaybe(args.branch);
  const metadata = fromInputMaybe(args.metadata);

  let receipt: WriteReceipt;
  try {
    const handle = await clients.write.addRelationship(
      args.sourceIdOrSlug,
      args.targetIdOrSlug,
      args.relationshipType,
      metadata,
      branch,
    );
    receipt = await handle.readable;
  } catch (error) {
    throw new GraphQLError(
      `Failed to add relationship: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }

  const result = await readAsCaller(clients.read, receipt, subject, branch);

  try {
    return asReadBackOf(toGqlPhDocument(result), receipt);
  } catch (error) {
    throw new GraphQLError(
      `Failed to convert document to GraphQL: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}

export async function updateRelationship(
  clients: RequestClients,
  args: {
    sourceIdOrSlug: string;
    targetIdOrSlug: string;
    relationshipType: string;
    metadata?: Record<string, unknown> | null;
    branch?: string | null;
  },
  subject?: AuthSubject,
): Promise<ReturnType<typeof toGqlPhDocument>> {
  const branch = fromInputMaybe(args.branch);
  // The action's metadata is required and nullable: omitting it clears the edge.
  const metadata = fromInputMaybe(args.metadata) ?? null;

  let receipt: WriteReceipt;
  try {
    const handle = await clients.write.updateRelationship(
      args.sourceIdOrSlug,
      args.targetIdOrSlug,
      args.relationshipType,
      metadata,
      branch,
    );
    receipt = await handle.readable;
  } catch (error) {
    throw new GraphQLError(
      `Failed to update relationship: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }

  const result = await readAsCaller(clients.read, receipt, subject, branch);

  try {
    return asReadBackOf(toGqlPhDocument(result), receipt);
  } catch (error) {
    throw new GraphQLError(
      `Failed to convert document to GraphQL: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}

export async function removeRelationship(
  clients: RequestClients,
  args: {
    sourceIdOrSlug: string;
    targetIdOrSlug: string;
    relationshipType: string;
    branch?: string | null;
  },
  subject?: AuthSubject,
): Promise<ReturnType<typeof toGqlPhDocument>> {
  const branch = fromInputMaybe(args.branch);

  let receipt: WriteReceipt;
  try {
    const handle = await clients.write.removeRelationship(
      args.sourceIdOrSlug,
      args.targetIdOrSlug,
      args.relationshipType,
      branch,
    );
    receipt = await handle.readable;
  } catch (error) {
    throw new GraphQLError(
      `Failed to remove relationship: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }

  const result = await readAsCaller(clients.read, receipt, subject, branch);

  try {
    return asReadBackOf(toGqlPhDocument(result), receipt);
  } catch (error) {
    throw new GraphQLError(
      `Failed to convert document to GraphQL: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}

export async function moveRelationship(
  clients: RequestClients,
  args: {
    sourceParentIdOrSlug: string;
    targetParentIdOrSlug: string;
    targetIdOrSlug: string;
    relationshipType: string;
    branch?: string | null;
  },
  subject?: AuthSubject,
): Promise<{
  source: ReturnType<typeof toGqlPhDocument>;
  target: ReturnType<typeof toGqlPhDocument>;
}> {
  const branch = fromInputMaybe(args.branch);

  let removed: WriteReceipt;
  let added: WriteReceipt;
  try {
    const handles = await clients.write.moveRelationship(
      args.sourceParentIdOrSlug,
      args.targetParentIdOrSlug,
      args.targetIdOrSlug,
      args.relationshipType,
      branch,
    );
    [removed, added] = await Promise.all([
      handles.removed.readable,
      handles.added.readable,
    ]);
  } catch (error) {
    throw new GraphQLError(
      `Failed to move relationship: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }

  const result = {
    source: await readAsCaller(clients.read, removed, subject, branch),
    target: await readAsCaller(clients.read, added, subject, branch),
  };

  try {
    return {
      source: asReadBackOf(toGqlPhDocument(result.source), removed),
      target: asReadBackOf(toGqlPhDocument(result.target), added),
    };
  } catch (error) {
    throw new GraphQLError(
      `Failed to convert documents to GraphQL: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}

/**
 * Deletes a document. With `signedDelete` (the caller's own signed
 * DELETE_DOCUMENT of it) the host completes that delete as its own work,
 * asking `mayDelete` for each document it removes; see
 * `ISignedDeleteWriteClient.deleteSigned`. Without one the host is asked to
 * build the delete, which the caller writes refuse unless the request
 * delegated a signer to the host.
 */
export async function deleteDocument(
  clients: RequestClients,
  args: {
    idOrSlug: string;
    propagate?: GqlPropagationMode | null;
    signedDelete?: ActionInput | null;
    mayDelete?: DeleteAuthorizer;
  },
): Promise<boolean> {
  await deleteDocumentReceipt(clients, args);
  return true;
}

export async function deleteDocumentReceipt(
  clients: RequestClients,
  args: Parameters<typeof deleteDocument>[1],
): Promise<WriteReceipt> {
  const propagate = toReactorPropagationMode(args.propagate);
  if (args.signedDelete) {
    return deleteSigned(
      clients.write,
      args.signedDelete,
      propagate,
      args.mayDelete,
    );
  }

  try {
    // Cascade discovery reads the relationship graph, as it always has.
    const incoming = await clients.read.getIncomingRelationships(
      args.idOrSlug,
      "child",
    );
    const driveParent = incoming.results.find((p) =>
      isDriveContainerType(p.header.documentType),
    );
    if (driveParent) {
      const documentId = await clients.read.resolveIdOrSlug(args.idOrSlug);
      return await removeNodeFromDrive(
        clients,
        driveParent.header.id,
        documentId,
      );
    } else {
      const handle = await clients.write.deleteDocument(
        args.idOrSlug,
        propagate,
      );
      return await handle.readable;
    }
  } catch (error) {
    throw new GraphQLError(
      `Failed to delete document: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}

/** Completes the caller's signed delete; see {@link deleteDocument}. */
async function deleteSigned(
  write: IReactorWriteClient | Pick<IReactorWriteClient, "deleteDocuments">,
  signedDelete: ActionInput,
  propagate: PropagationMode | undefined,
  mayDelete: DeleteAuthorizer | undefined,
): Promise<WriteReceipt> {
  if (!completesSignedDeletes(write)) {
    throw new GraphQLError("This host cannot complete a signed delete", {
      extensions: { code: "BAD_USER_INPUT" },
    });
  }
  const [action] = toSubmittableActions([signedDelete]);
  try {
    const handle = await write.deleteSigned({
      action,
      ...(propagate === undefined ? {} : { propagate }),
      ...(mayDelete ? { mayDelete } : {}),
    });
    return await handle.readable;
  } catch (error) {
    throw new GraphQLError(
      `Failed to delete document: ${error instanceof Error ? error.message : "Unknown error"}`,
      InvalidSignedDeleteError.isError(error)
        ? { extensions: { code: "BAD_USER_INPUT" } }
        : undefined,
    );
  }
}

/** The document a signed DELETE_DOCUMENT deletes, or undefined for any other action. */
export function signedDeleteTarget(
  signedDelete: ActionInput,
): string | undefined {
  const documentId = (signedDelete.input as { documentId?: unknown } | null)
    ?.documentId;
  return signedDelete.type === "DELETE_DOCUMENT" &&
    typeof documentId === "string"
    ? documentId
    : undefined;
}

export async function deleteDocuments(
  write: Pick<IReactorWriteClient, "deleteDocuments">,
  args: {
    idsOrSlugs: readonly string[];
    propagate?: GqlPropagationMode | null;
    signedDeletes?: readonly ActionInput[] | null;
    mayDelete?: DeleteAuthorizer;
  },
): Promise<boolean> {
  const propagate = toReactorPropagationMode(args.propagate);
  const idsOrSlugs = [...args.idsOrSlugs];
  if (args.signedDeletes) {
    await Promise.all(
      args.signedDeletes.map((signedDelete) =>
        deleteSigned(write, signedDelete, propagate, args.mayDelete),
      ),
    );
    return true;
  }

  try {
    const handles = await write.deleteDocuments(idsOrSlugs, propagate);
    await Promise.all(handles.map((handle) => handle.readable));
    return true;
  } catch (error) {
    throw new GraphQLError(
      `Failed to delete documents: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }
}

/**
 * Registers a sync channel, or reports the state of one already registered.
 *
 * `boundAddress` claims a channel at creation for the subject that created it.
 * An anonymously created channel is left unbound, which is not a permission but
 * an unanswered question: the first authenticated subject to use it adopts it.
 */
export async function touchChannel(
  syncManager: ISyncManager,
  args: {
    input: {
      id: string;
      name: string;
      collectionId: string;
      filter: {
        documentId: readonly string[];
        scope: readonly string[];
        branch: string;
      };
      sinceTimestampUtcMs: string;
      manifest?: unknown;
    };
  },
  boundAddress?: string,
): Promise<{
  success: boolean;
  ackOrdinal: number;
  manifest: PeerManifest;
}> {
  // A touch without a manifest is a client without the feature: silent.
  const peer = readPeerManifest(args.input.manifest);

  let existing;
  try {
    existing = syncManager.getById(args.input.id);
  } catch {
    // getById will throw if the remote does not exist
  }
  if (existing) {
    await syncManager.setPeerManifest(args.input.id, peer);
    return {
      success: true,
      ackOrdinal: existing.channel.inbox.ackOrdinal,
      manifest: syncManager.localManifest(),
    };
  }

  const filter: RemoteFilter = {
    documentId: [...args.input.filter.documentId],
    scope: [...args.input.filter.scope],
    branch: args.input.filter.branch,
  };

  const options = {
    sinceTimestampUtcMs: args.input.sinceTimestampUtcMs,
    boundAddress,
  };

  try {
    await syncManager.add(
      args.input.name,
      DriveCollectionId.fromKey(args.input.collectionId),
      {
        type: "polling",
        parameters: {},
      },
      filter,
      options,
      args.input.id,
      peer,
    );
  } catch (error) {
    throw new GraphQLError(
      `Failed to create channel: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }

  return {
    success: true,
    ackOrdinal: 0,
    manifest: syncManager.localManifest(),
  };
}

export async function syncHolds(
  syncManager: ISyncManager,
  args: { remoteName?: string | null; documentId?: string | null },
) {
  const holds = await syncManager.listHolds({
    remoteName: args.remoteName ?? undefined,
    documentId: args.documentId ?? undefined,
  });
  return holds.map((hold) => ({
    ...hold,
    reason: { ...hold.reason, peerSupports: [...hold.reason.peerSupports] },
    heldAtUtcMs: String(hold.heldAtUtcMs),
  }));
}

export function peerAgreement(
  syncManager: ISyncManager,
  args: { collectionId: string },
) {
  const agreement = syncManager.agreement();
  const members = [...agreement.members([args.collectionId])].map(
    ([remoteName, supports]) => ({
      remoteName,
      announced: "revision" in supports,
      protocols: supports.protocols,
      features: supports.features,
    }),
  );
  return {
    collectionId: args.collectionId,
    local: agreement.local(),
    members,
    limitedBy: Object.keys(agreement.basis().wanted).map((protocol) => ({
      protocol,
      remoteNames: agreement.limitedBy(args.collectionId, protocol),
    })),
  };
}

/** `connecting`, `live`, `error`, or `refused` when the peer refused this host's credential. */
export type RemoteState = "connecting" | "live" | "error" | "refused";

/** One row of `Query.remotes`: a remote's status, for an operator or a launcher. */
export type RemoteRow = {
  name: string;
  collectionId: string;
  url: string | null;
  state: RemoteState;
  lastSyncedAtUtcMs: string | null;
  peerSeenAtUtcMs: string | null;
  error: string | null;
  /** The channel's dead-letter mailbox depth, as `inspection { remotes }` counts it. */
  deadLetters: number;
};

/** A remote a remote-drive mutation registered, or found already registered. */
export type AttachedRemoteDrive = {
  remote: RemoteRow;
  added: boolean;
};

function channelUrl(config: ChannelConfig): string | null {
  const url = config.parameters.url;
  return typeof url === "string" ? url : null;
}

function remoteState(snapshot: ConnectionStateSnapshot): RemoteState {
  switch (snapshot.state) {
    case "connected":
      return "live";
    case "connecting":
    case "reconnecting":
      return "connecting";
    case "error":
    case "disconnected":
      return snapshot.requiresAuth ? "refused" : "error";
  }
}

function remoteStateError(
  state: RemoteState,
  snapshot: ConnectionStateSnapshot,
): string | null {
  switch (state) {
    case "refused":
      return "The peer refused this host's credential";
    case "error":
      return snapshot.state === "disconnected"
        ? "The channel is shut down"
        : "The last request to the peer failed";
    default:
      return null;
  }
}

/** The later of the two cursors' last sync. */
function lastSyncedAt(inspection: RemoteSyncInspection | undefined) {
  const times = [
    inspection?.inboxCursor.lastSyncedAtUtcMs,
    inspection?.outboxCursor.lastSyncedAtUtcMs,
  ].filter((time): time is number => typeof time === "number");
  return times.length > 0 ? String(Math.max(...times)) : null;
}

function liveRemoteRow(
  remote: SyncRemote,
  inspection: RemoteSyncInspection | undefined,
): RemoteRow {
  const snapshot = remote.channel.getConnectionState();
  const state = remoteState(snapshot);
  return {
    name: remote.meta.name,
    collectionId: remote.meta.collectionId.key,
    url: channelUrl(remote.meta.channelConfig),
    state,
    lastSyncedAtUtcMs: lastSyncedAt(inspection),
    peerSeenAtUtcMs: remote.meta.peer
      ? String(remote.meta.peer.receivedAtUtcMs)
      : null,
    error: remoteStateError(state, snapshot),
    deadLetters: remote.channel.deadLetter.items.length,
  };
}

/**
 * This host's sync remotes: those with a channel (`syncManager.list()`, each
 * channel's connection state), then those whose channel did not connect
 * (their records kept for a retry), which only the sync inspector lists. The
 * inspector also gives the cursors' last sync times; it is the source
 * `inspection { remotes }` reads, so both list the same remotes.
 */
export async function remotes(
  syncManager: ISyncManager,
  inspector: ISyncInspector | undefined,
): Promise<RemoteRow[]> {
  const inspections = inspector ? await inspector.inspectRemotes() : [];
  const byName = new Map(
    inspections.map((inspection) => [inspection.remoteName, inspection]),
  );
  const rows = syncManager
    .list()
    .map((remote) => liveRemoteRow(remote, byName.get(remote.meta.name)));
  const live = new Set(rows.map((row) => row.name));
  for (const inspection of inspections) {
    const unconnected = inspection.unconnected;
    if (!unconnected || live.has(inspection.remoteName)) continue;
    rows.push({
      name: inspection.remoteName,
      collectionId: unconnected.collectionId,
      url: unconnected.url ?? null,
      state: inspection.connection.snapshot.requiresAuth ? "refused" : "error",
      lastSyncedAtUtcMs: lastSyncedAt(inspection),
      peerSeenAtUtcMs: null,
      error: unconnected.error,
      deadLetters: inspection.mailboxDepths.deadLetter,
    });
  }
  return rows;
}

/** `remote-drive-<driveId>`, or the first `-<n>` after it that is free. */
export function remoteDriveName(
  driveId: string,
  taken: ReadonlySet<string>,
): string {
  const base = `remote-drive-${driveId}`;
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const name = `${base}-${n}`;
    if (!taken.has(name)) return name;
  }
}

/** A failure after which the sync manager keeps the remote's record. */
function keepsRecord(error: unknown): boolean {
  if (isDriveAuthError(error)) return true;
  const category = (error as { category?: unknown } | null)?.category;
  return category === "network" || category === "timeout";
}

/** Per sync manager, by collection and endpoint: the attach under way. */
const attachesInFlight = new WeakMap<
  ISyncManager,
  Map<string, Promise<AttachedRemoteDrive>>
>();

/**
 * Syncs `driveId` with the peer at `endpoint` (its GraphQL URL) through a
 * `gql` request channel. A remote already syncing that drive with that peer
 * is returned as it is (`added: false`), so a restart or a repeated call adds
 * nothing; one stored but not connected is retried under its own name. A new
 * one is named by {@link remoteDriveName}. A remote whose first contact fails
 * is kept by the sync manager and returned in state `error` or `refused`;
 * only a failure that drops it (an unusable config) throws. A call made while
 * another for the same drive and peer is under way (a double submit, or the
 * boot and a mutation) joins it and gets its row with `added: false`.
 */
export async function attachRemoteDrive(
  syncManager: ISyncManager,
  inspector: ISyncInspector | undefined,
  driveId: string,
  endpoint: string,
): Promise<AttachedRemoteDrive> {
  const key = `${DriveCollectionId.forDrive(driveId).key} ${endpoint}`;
  let inFlight = attachesInFlight.get(syncManager);
  if (!inFlight) {
    inFlight = new Map();
    attachesInFlight.set(syncManager, inFlight);
  }
  const pending = inFlight.get(key);
  if (pending) {
    return { remote: (await pending).remote, added: false };
  }
  const attaching = attachOnce(syncManager, inspector, driveId, endpoint);
  inFlight.set(key, attaching);
  try {
    return await attaching;
  } finally {
    inFlight.delete(key);
  }
}

async function attachOnce(
  syncManager: ISyncManager,
  inspector: ISyncInspector | undefined,
  driveId: string,
  endpoint: string,
): Promise<AttachedRemoteDrive> {
  const collectionId = DriveCollectionId.forDrive(driveId);
  const rows = await remotes(syncManager, inspector);
  const same = rows.find(
    (row) => row.collectionId === collectionId.key && row.url === endpoint,
  );
  const live = same
    ? syncManager.list().find((remote) => remote.meta.name === same.name)
    : undefined;
  if (same && live) return { remote: same, added: false };

  const name =
    same?.name ?? remoteDriveName(driveId, new Set(rows.map((r) => r.name)));
  try {
    await syncManager.add(name, collectionId, {
      type: GQL_CHANNEL_TYPE,
      parameters: { url: endpoint },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const kept = (await remotes(syncManager, inspector)).find(
      (row) => row.name === name,
    );
    if (kept) return { remote: kept, added: true };
    if (!inspector && keepsRecord(error)) {
      return {
        remote: {
          name,
          collectionId: collectionId.key,
          url: endpoint,
          state: isDriveAuthError(error) ? "refused" : "error",
          lastSyncedAtUtcMs: null,
          peerSeenAtUtcMs: null,
          error: message,
          deadLetters: 0,
        },
        added: true,
      };
    }
    throw new GraphQLError(`Failed to add remote "${name}": ${message}`);
  }
  const added = (await remotes(syncManager, inspector)).find(
    (row) => row.name === name,
  );
  return {
    remote: added ?? liveRemoteRow(syncManager.getByName(name), undefined),
    added: true,
  };
}

/** What `GET <host>/d/<drive>` answers with, as far as a remote needs it. */
export type RemoteDriveInfo = { id: string; graphqlEndpoint: string };

/** How long a peer has to answer a drive-info read, body included. */
export const DRIVE_INFO_TIMEOUT_MS = 10_000;

/** The drive id or slug a drive URL names: its last path segment. */
function driveRefOf(url: URL): string {
  const segment = url.pathname.split("/").filter(Boolean).pop() ?? "";
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function fetchFailure(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const cause = (error as { cause?: unknown }).cause;
  return cause instanceof Error
    ? `${error.message} (${cause.message})`
    : error.message;
}

/**
 * Reads a peer's drive info (`GET <host>/d/<drive>`), with this host's sync
 * bearer whenever there is one: a peer under DOCUMENT_PERMISSIONS refuses a
 * protected drive to an anonymous caller. As reactor-browser's
 * `fetchDriveInfo`, for a server: a refusal or an absent drive throws.
 *
 * The bearer is never sent on: a redirect is refused, and the peer has
 * `timeoutMs` to answer. Its answer is checked, since it decides what this
 * host syncs and where to: the drive must be the one the URL names (by id or
 * slug), so a peer cannot answer with the id of another drive this host holds
 * and have it pushed, and the GraphQL endpoint must be on the URL's origin.
 */
export async function fetchRemoteDriveInfo(
  url: string,
  jwtHandler: JwtHandler | undefined,
  timeoutMs: number = DRIVE_INFO_TIMEOUT_MS,
): Promise<RemoteDriveInfo> {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    throw new GraphQLError(`Not a drive URL: ${url}`);
  }
  let token: string | undefined;
  try {
    token = await jwtHandler?.(url);
  } catch {
    token = undefined;
  }
  let response: Response;
  try {
    response = await fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new GraphQLError(`${url} did not answer within ${timeoutMs} ms`);
    }
    throw new GraphQLError(`Could not reach ${url}: ${fetchFailure(error)}`);
  }
  let body: {
    id?: unknown;
    slug?: unknown;
    graphqlEndpoint?: unknown;
    reason?: unknown;
  };
  try {
    body = (await response.json()) as typeof body;
  } catch {
    body = {};
  }
  if (!response.ok) {
    const reason = typeof body.reason === "string" ? ` (${body.reason})` : "";
    throw new GraphQLError(
      `Failed to resolve drive info from ${url}: HTTP ${response.status}${reason}`,
    );
  }
  if (typeof body.id !== "string" || !body.id) {
    throw new GraphQLError(`${url} did not answer with a drive`);
  }
  const named = driveRefOf(target);
  if (body.id !== named && body.slug !== named) {
    throw new GraphQLError(
      `${url} answered with drive "${body.id}", which is not the drive "${named}" the URL names`,
    );
  }
  if (typeof body.graphqlEndpoint !== "string") {
    return { id: body.id, graphqlEndpoint: parseDriveUrl(url).graphqlEndpoint };
  }
  let endpoint: URL;
  try {
    endpoint = new URL(body.graphqlEndpoint, target);
  } catch {
    throw new GraphQLError(
      `${url} answered with an unusable GraphQL endpoint: ${body.graphqlEndpoint}`,
    );
  }
  if (endpoint.origin !== target.origin) {
    throw new GraphQLError(
      `${url} names a GraphQL endpoint on another origin (${endpoint.href}); add the drive by its URL on that origin`,
    );
  }
  return { id: body.id, graphqlEndpoint: endpoint.href };
}

/** Syncs a peer's drive; see {@link attachRemoteDrive}. */
export async function addRemoteDrive(
  syncManager: ISyncManager,
  source: { inspector?: ISyncInspector; jwtHandler?: JwtHandler },
  args: { url: string },
): Promise<RemoteRow> {
  const info = await fetchRemoteDriveInfo(args.url, source.jwtHandler);
  const attached = await attachRemoteDrive(
    syncManager,
    source.inspector,
    info.id,
    info.graphqlEndpoint,
  );
  return attached.remote;
}

/**
 * Pushes a drive of this host to a peer that may not hold it yet: the remote
 * is registered without reading the peer's drive info, on the GraphQL
 * endpoint `parseDriveUrl` derives from `url`. `driveId` is the local drive's
 * canonical id, which the collection is keyed on.
 */
export async function publishDrive(
  syncManager: ISyncManager,
  inspector: ISyncInspector | undefined,
  args: { url: string; driveId: string },
): Promise<RemoteRow> {
  let endpoint: string;
  try {
    endpoint = parseDriveUrl(args.url).graphqlEndpoint;
  } catch {
    throw new GraphQLError(`Not a drive URL: ${args.url}`);
  }
  const attached = await attachRemoteDrive(
    syncManager,
    inspector,
    args.driveId,
    endpoint,
  );
  return attached.remote;
}

/** Stops syncing with a remote, connected or not, and forgets it. */
export async function removeRemoteDrive(
  syncManager: ISyncManager,
  args: { name: string },
): Promise<boolean> {
  try {
    await syncManager.remove(args.name);
  } catch (error) {
    throw new GraphQLError(
      error instanceof Error ? error.message : String(error),
    );
  }
  return true;
}

/**
 * The sync operations in `syncOps` this subject may not be served.
 *
 * A sync operation is one document, one branch and (from the outbox) one scope,
 * so the answer is per entry rather than per operation: an entry is withheld
 * whole or served whole, which is what keeps a scope's operation sequence
 * unbroken for whoever does receive it. A dead letter can name several scopes,
 * and is withheld only when the policy serves none of them -- the metadata
 * scopes are readable by every holder, so in practice a dead letter naming one
 * is always served.
 *
 * The policy is read once per document and branch, and the memo lives no longer
 * than this call: a poll must not answer from a policy that changed between
 * polls, since the widening case is exactly the one holding exists to serve.
 *
 * A read that fails for any reason other than the document being absent is
 * allowed to propagate. The poll then fails, the puller retries, and nothing is
 * served in the meantime -- which is the safe direction, and a visible one.
 */
export async function collectHeldSyncOperations(
  syncOps: ReadonlyArray<SyncOperation>,
  gate: SyncScopeGate,
  subject: AuthSubject,
  signal?: AbortSignal,
): Promise<Set<string>> {
  const held = new Set<string>();
  const predicates = new Map<string, Promise<(scope: string) => boolean>>();

  for (const syncOp of syncOps) {
    const key = `${syncOp.documentId}\u0000${syncOp.branch}`;
    let predicate = predicates.get(key);
    if (!predicate) {
      predicate = gate.scopePredicateById(
        syncOp.documentId,
        subject,
        syncOp.branch,
        signal,
      );
      predicates.set(key, predicate);
    }

    const readable = await predicate;
    if (!syncOp.scopes.some((scope) => readable(scope))) {
      held.add(syncOp.id);
    }
  }

  return held;
}

/**
 * Polls the switchboard for new sync envelopes and acknowledges previously
 * received operations.
 *
 * `forbiddenIds` and `heldOpIds` are two different refusals. A forbidden
 * document is consumed: its delivery counters are advanced as though it had
 * been sent, so it is never reconsidered. A held sync operation is withheld:
 * nothing about it is touched, so a policy that later widens serves it whole on
 * a subsequent poll. Which one applies is the caller's decision, and the two
 * are intersected, so a document refused either way is not served.
 *
 * Ordinal frames of reference:
 * - `outboxAck` / `outboxLatest`: switchboard's ordinals (used to trim/filter
 *   the switchboard's outbox)
 * - `ackOrdinal` in the response: the pushing client's ordinals (highest
 *   client ordinal the switchboard has successfully applied, so the client
 *   can trim its own outbox)
 */
export function pollSyncEnvelopes(
  syncManager: ISyncManager,
  args: {
    channelId: string;
    outboxAck: number;
    outboxLatest: number;
    manifestRevision?: string | null;
    refusals?: ReadonlyArray<PollRefusal> | null;
  },
  forbiddenIds: ReadonlySet<string> = new Set(),
  heldOpIds: ReadonlySet<string> = new Set(),
  gatedOpIds?: ReadonlySet<string>,
): {
  envelopes: any[];
  ackOrdinal: number;
  deadLetters: Array<{
    documentId: string;
    error: string;
    errorType: string;
    jobId: string;
    branch: string;
    scopes: string[];
    operationCount: number;
  }>;
  hasMore: boolean;
  manifestRevision: string;
  peerManifestRevision: string | null;
} {
  // The gate ran against a snapshot taken before its first await, so an entry
  // the outbox gained while it was deciding carries no verdict. Serving one
  // would hand over a scope nobody authorized, so an entry the gate never saw
  // is held exactly like one it refused -- withheld, not consumed, which leaves
  // it in the outbox for the next poll to evaluate properly.
  const isHeld = (syncOp: SyncOperation): boolean =>
    heldOpIds.has(syncOp.id) ||
    (gatedOpIds !== undefined && !gatedOpIds.has(syncOp.id));

  let remote;
  try {
    remote = syncManager.getById(args.channelId);
  } catch (error) {
    throw new GraphQLError(
      `Channel not found: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
  }

  // The subgraph's drive and binding checks run before this call, so reaching
  // here is an authorized poll: the only evidence the switchboard has that this
  // channel still has a holder.
  remote.channel.notePoll();

  const revisions = {
    manifestRevision: syncManager.localManifest().revision,
    peerManifestRevision: remote.meta.peer?.manifest?.revision ?? null,
  };

  // Dead-letter items can originate from failed inbox jobs whose documentId is
  // outside this channel's collection, so they are filtered by the caller's read
  // access independently of the outbox (see the poll resolver in subgraph.ts).
  const deadLetters = remote.channel.deadLetter.items
    .filter((syncOp) => !forbiddenIds.has(syncOp.documentId) && !isHeld(syncOp))
    .map((syncOp) => ({
      documentId: syncOp.documentId,
      error: syncOp.error?.message ?? "Unknown error",
      // Sent so a peer mirrors this replica's quarantine decision rather than
      // freezing a document it is deliberately still syncing.
      errorType: syncOperationErrorType(syncOp.error),
      jobId: syncOp.jobId,
      branch: syncOp.branch,
      scopes: syncOp.scopes,
      operationCount: syncOp.operations.length,
    }));

  // Trim acked outbox items, but only those we have fully emitted to this
  // client. Without the emittedCount guard, a syncOp queued behind a page cap
  // (never sent) would be dropped when ackOrdinal sweeps past its ordinals,
  // because ackOrdinal can be advanced by OTHER syncOps the client did
  // receive — same root-cause class as the resolver's per-op filter bug.
  if (args.outboxAck > 0) {
    const ackOrdinal = args.outboxAck;
    const outbox = remote.channel.outbox;
    const toRemove: SyncOperation[] = [];
    for (const syncOp of outbox.items) {
      const fullyEmitted =
        (syncOp.emittedCount ?? 0) >= syncOp.operations.length;
      if (!fullyEmitted) continue;
      let maxOrdinal = 0;
      for (const op of syncOp.operations) {
        if (op.context.ordinal > maxOrdinal) maxOrdinal = op.context.ordinal;
      }
      if (maxOrdinal <= ackOrdinal) {
        toRemove.push(syncOp);
      }
    }
    if (toRemove.length > 0) {
      for (const syncOp of toRemove) {
        syncOp.executed();
      }
      outbox.remove(...toRemove);
    }
  }

  const operations = remote.channel.outbox.items;

  // Drain forbidden operations: mark them fully delivered so the page loop's
  // `remaining.length === 0` guard skips them (never emitted to this caller) and
  // the ack trim above evicts them on a later poll. The caller proved they may
  // not read these documents, so advancing the cursor past them is correct and
  // avoids re-evaluating them every poll.
  if (forbiddenIds.size > 0) {
    for (const syncOp of operations) {
      if (forbiddenIds.has(syncOp.documentId)) {
        syncOp.deliveredCount = syncOp.operations.length;
        syncOp.emittedCount = syncOp.operations.length;
      }
    }
  }

  if (operations.length === 0) {
    return {
      envelopes: [],
      ackOrdinal: remote.channel.inbox.ackOrdinal,
      deadLetters,
      hasMore: false,
      ...revisions,
    };
  }

  // Dependencies point backward in ordinal order, so sorting by first op
  // ordinal preserves dependency ordering across the page.
  const sorted = [...operations].sort((a, b) => {
    const aOrdinal = a.operations[0]?.context.ordinal ?? 0;
    const bOrdinal = b.operations[0]?.context.ordinal ?? 0;
    return aOrdinal - bOrdinal;
  });

  const envelopes: SyncEnvelopeArg[] = [];
  let pageOps = 0;
  let hasMore = false;
  let maxOrdinal = args.outboxLatest;

  outer: for (const syncOp of sorted) {
    if (pageOps >= MAX_OPERATIONS_PER_PAGE) {
      hasMore = true;
      break;
    }

    // Before the delivery cursor is read or written, because holding must leave
    // no trace: the counters are what a later ack sweep consults to decide the
    // entry was delivered and may be evicted. A hold sets no hasMore either --
    // there is no later page that would serve it, so claiming one would spin the
    // puller.
    if (isHeld(syncOp)) continue;

    // Advance the per-syncOp delivery cursor past leading ops the client has
    // both received (outboxLatest) and we have previously emitted
    // (emittedCount). Gating on emittedCount prevents skipping ops that were
    // never sent because an earlier syncOp filled the page cap — a syncOp
    // queued behind that cap has emittedCount = 0 and stays un-advanced even
    // when outboxLatest sweeps past its ordinals. Gating on outboxLatest
    // (rather than emittedCount alone) keeps response-loss recovery: emitted
    // but unconfirmed ops re-emit on the next poll.
    syncOp.deliveredCount ??= 0;
    syncOp.emittedCount ??= 0;
    // A restarted client polls from its cursor; a forbidden drain stays put.
    if (!forbiddenIds.has(syncOp.documentId)) {
      while (
        syncOp.deliveredCount > 0 &&
        syncOp.operations[syncOp.deliveredCount - 1].context.ordinal >
          args.outboxLatest
      ) {
        syncOp.deliveredCount -= 1;
      }
    }
    while (
      syncOp.deliveredCount < syncOp.emittedCount &&
      syncOp.operations[syncOp.deliveredCount].context.ordinal <=
        args.outboxLatest
    ) {
      syncOp.deliveredCount += 1;
    }

    const remaining = syncOp.operations.slice(syncOp.deliveredCount);
    if (remaining.length === 0) continue;

    let prevPartKey: string | undefined;
    let partIdx = 0;
    let i = 0;
    while (i < remaining.length) {
      if (pageOps >= MAX_OPERATIONS_PER_PAGE) {
        hasMore = true;
        break outer;
      }

      const remainingPage = MAX_OPERATIONS_PER_PAGE - pageOps;
      // Always emit at least one op so an oversized single op makes progress.
      const chunkSize = Math.max(
        1,
        Math.min(
          MAX_OPERATIONS_PER_ENVELOPE,
          remainingPage,
          remaining.length - i,
        ),
      );
      const slice = remaining.slice(i, i + chunkSize);

      const isOnly =
        remaining.length <= MAX_OPERATIONS_PER_ENVELOPE &&
        remaining.length <= remainingPage;
      const baseKey = syncOp.jobId || undefined;
      const partKey = isOnly
        ? baseKey
        : baseKey
          ? `${baseKey}__p${partIdx}`
          : undefined;
      const partDeps =
        partIdx === 0
          ? syncOp.jobDependencies.filter(Boolean)
          : prevPartKey
            ? [prevPartKey]
            : [];

      for (const op of slice) {
        if (op.context.ordinal > maxOrdinal) maxOrdinal = op.context.ordinal;
      }

      envelopes.push({
        type: "OPERATIONS",
        channelMeta: { id: args.channelId },
        operations: slice.map((op) => ({
          operation: serializeOperationForGraphQL(op.operation),
          context: op.context,
        })),
        cursor: {
          remoteName: remote.meta.name,
          cursorOrdinal: 0,
          lastSyncedAtUtcMs: Date.now().toString(),
        },
        key: partKey,
        dependsOn: partDeps.length > 0 ? partDeps : undefined,
      });

      pageOps += slice.length;
      i += slice.length;
      prevPartKey = partKey;
      partIdx++;

      // Record how far through this syncOp we have emitted. The cursor advance
      // above only moves past ops counted here, so an unsent syncOp (e.g. one
      // that never reached emission because of the page cap) cannot have its
      // delivery cursor advanced by a future poll's outboxLatest.
      const emittedThrough = syncOp.deliveredCount + i;
      if (emittedThrough > syncOp.emittedCount) {
        syncOp.emittedCount = emittedThrough;
      }

      if (i < remaining.length && pageOps >= MAX_OPERATIONS_PER_PAGE) {
        hasMore = true;
        break outer;
      }
    }
  }

  for (const envelope of envelopes) {
    if (envelope.cursor) envelope.cursor.cursorOrdinal = maxOrdinal;
  }

  return {
    envelopes,
    ackOrdinal: remote.channel.inbox.ackOrdinal,
    deadLetters,
    hasMore,
    ...revisions,
  };
}

type SyncEnvelopeArg = {
  type: string;
  channelMeta: { id: string };
  operations?: Array<{
    operation: any;
    context: {
      documentId: string;
      documentType: string;
      scope: string;
      branch: string;
      ordinal: number;
    };
  }> | null;
  cursor?: {
    remoteName: string;
    cursorOrdinal: number;
    lastSyncedAtUtcMs?: string | null;
  } | null;
  key?: string;
  dependsOn?: string[];
};

export type PollRefusal = {
  documentId: string;
  branch: string;
  kind?: string | null;
};

const MARKER_REFUSAL = "marker";

/**
 * The client's UNSUPPORTED_PROTOCOL refusals of polled rows. Each becomes a hold
 * for that client, as a pushed refusal does, rather than counting as delivered.
 * A refused marker is not a hold: {@link recordPollMarkerRefusals} takes it.
 * A kind this server does not know is ignored.
 */
export function holdPollRefusals(
  syncManager: ISyncManager,
  channelId: string,
  all: ReadonlyArray<PollRefusal> | null | undefined,
): void {
  const refusals = all?.filter(
    (refusal) => refusal.kind === undefined || refusal.kind === null,
  );
  if (!refusals?.length) return;
  let remote;
  try {
    remote = syncManager.getById(channelId);
  } catch {
    // The poll resolver reports the missing channel.
    return;
  }
  const refused = refusals.map((refusal) => {
    const syncOp = new SyncOperation(
      crypto.randomUUID(),
      "",
      [],
      remote.meta.name,
      refusal.documentId,
      [],
      refusal.branch,
      [],
    );
    syncOp.failed(
      new ChannelError(
        ChannelErrorSource.Outbox,
        new Error(`Refused by ${remote.meta.name}`),
        "UNSUPPORTED_PROTOCOL",
      ),
    );
    return syncOp;
  });
  remote.channel.deadLetter.add(...refused);
}

/**
 * The client's refusals of purge markers it polled. Persisted before the poll is
 * served; a failure fails the poll, and the client reports them again. The sync
 * manager keeps only refusals of markers this remote was owed.
 */
export async function recordPollMarkerRefusals(
  syncManager: ISyncManager,
  channelId: string,
  all: ReadonlyArray<PollRefusal> | null | undefined,
): Promise<void> {
  const refusals = all?.filter((refusal) => refusal.kind === MARKER_REFUSAL);
  if (!refusals?.length) return;
  if (!supportsPurgeRefusals(syncManager)) return;
  let remote;
  try {
    remote = syncManager.getById(channelId);
  } catch {
    // The poll resolver reports the missing channel.
    return;
  }
  try {
    await syncManager.recordPolledMarkerRefusals(
      remote.meta.name,
      refusals.map(({ documentId, branch }) => ({ documentId, branch })),
    );
  } catch (error) {
    throw new RefusalNotRecordedError(error);
  }
}

/**
 * A poll naming no revision is from a client without peer agreement: it is
 * recorded silent, and what it can no longer run is held, before it is served.
 */
export async function silenceUnversionedPoll(
  syncManager: ISyncManager,
  channelId: string,
  manifestRevision: string | null | undefined,
): Promise<void> {
  if (typeof manifestRevision === "string") return;
  let remote;
  try {
    remote = syncManager.getById(channelId);
  } catch {
    // The poll resolver reports the missing channel.
    return;
  }
  if (remote.meta.peer?.manifest) {
    await syncManager.setPeerManifest(channelId, null);
  }
}

/**
 * Receives sync envelopes pushed by a client and adds them to the
 * appropriate channel inboxes.
 *
 * The `ordinal` in each operation's context is the client's local ordinal.
 * It must be preserved because the inbox mailbox tracks applied ordinals
 * and returns the highest one as `ackOrdinal` in pollSyncEnvelopes.
 *
 * `onQueued` is called each time an inbox takes its operations, with the ids
 * of the documents they are for: a later failure (another channel's inbox,
 * the received markers) does not take back operations already queued.
 */
export async function pushSyncEnvelopes(
  syncManager: ISyncManager,
  args: {
    envelopes: SyncEnvelopeArg[];
  },
  onQueued?: (documentIds: ReadonlySet<string>) => void,
): Promise<boolean> {
  type RemoteRef = ReturnType<ISyncManager["getById"]>;
  const remoteSyncOps = new Map<RemoteRef, SyncOperation[]>();

  for (const envelope of args.envelopes) {
    let remote: RemoteRef;
    try {
      remote = syncManager.getById(envelope.channelMeta.id);
    } catch (error) {
      throw new GraphQLError(
        `Channel not found: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
    }

    if (!envelope.operations || envelope.operations.length === 0) {
      continue;
    }

    // A Manual-poll holder never polls on a schedule, so a push is the only
    // liveness it ever reports. It is stamped below the empty-envelope exit,
    // and after the caller's per-operation checks upstream: an envelope
    // carrying nothing is authorized by nothing, so it proves nothing.
    remote.channel.notePoll();

    const syncOps = envelopesToSyncOperations(
      envelope as Parameters<typeof envelopesToSyncOperations>[0],
      remote.meta.name,
    );

    if (!remoteSyncOps.has(remote)) {
      remoteSyncOps.set(remote, []);
    }
    remoteSyncOps.get(remote)!.push(...syncOps);
  }

  for (const [remote, syncOps] of remoteSyncOps) {
    const consolidated = consolidateSyncOperations(syncOps);

    const validKeys = new Set(
      consolidated.map((op) => op.jobId).filter(Boolean),
    );
    for (const syncOp of consolidated) {
      syncOp.jobDependencies = syncOp.jobDependencies.filter((dep) =>
        validKeys.has(dep),
      );
    }

    remote.channel.inbox.add(...consolidated);
    onQueued?.(new Set(consolidated.map((op) => op.documentId)));
  }

  // A received marker is stored before the pusher hears it arrived.
  try {
    await syncManager.receiptsStored?.(
      [...remoteSyncOps.keys()].map((remote) => remote.meta.name),
    );
  } catch (error) {
    throw new GraphQLError(
      `Failed to store received markers: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return true;
}
