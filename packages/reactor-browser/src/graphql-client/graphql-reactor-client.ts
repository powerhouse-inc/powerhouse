import { getPHStore } from "../hooks/ph-store.js";
import {
  addFile,
  driveDocumentModelModule,
} from "@powerhousedao/shared/document-drive";
import type {
  BatchExecutionRequest,
  BatchExecutionResult,
  ConsistencyToken,
  CreateProtocolVersionsOptions,
  DocumentChangeEvent,
  NewDocumentOptions,
  DocumentChangeType,
  DocumentRelationship,
  ExecutionJobPlan,
  IDriveNodeSource,
  IDriveReadClient,
  IDriveWriteClient,
  IModelIndexClient,
  IReactorWriteClient,
  JobInfo,
  JobResultSummary,
  JobStatus,
  OperationFilter,
  PagedResults,
  PagingOptions,
  PropagationMode,
  SearchFilter,
  UndoRedoAvailability,
  UndoRedoTargets,
  ViewFilter,
  WriteHandle,
  WriteReceipt,
} from "@powerhousedao/reactor";
import type {
  BaseReducerCapabilities,
  CreateDocumentActionInput,
  ISigner,
  PHDocumentState,
  ProtocolVersions,
  SignaturePolicy,
} from "@powerhousedao/shared/document-model";
import {
  actions,
  actionSigningTarget,
  createVersionsOf,
  creationActions,
  headNewDocument,
  normalizeDocumentModelVersion,
  capabilitiesOf,
  serializeByKey,
  undoCapabilitiesOf,
  undoNeedsTargets,
  undoRedoActions,
  undoRedoAvailabilityOf,
  selectDocumentModelModule,
  toTransportAction,
} from "@powerhousedao/shared/document-model";
import type {
  Action,
  DocumentModelModule,
  Operation,
  PHDocument,
} from "document-model";
import { IndexQueryError, isIndexError, logger } from "document-model";
import { print } from "graphql";
import { GraphQLClient, type Variables } from "graphql-request";
import { createClient } from "../graphql/client.js";
import {
  DocumentChangeType as GqlDocumentChangeType,
  PropagationMode as GqlPropagationMode,
  PhDocumentFieldsFragmentDoc,
  type DocumentRelationshipFieldsFragment,
  type GetDocumentQuery,
  type JobInfoWithBarrierFragment,
  type OperationsFilterInput,
  type PagingInput,
  type PhDocumentFieldsFragment,
  type SdkFunctionWrapper,
  type ViewFilterInput,
} from "../graphql/gen/schema.js";
import type { ReactorGraphQLClient } from "../graphql/types.js";
import { DRIVE_DOCUMENT_TYPES } from "../constants.js";
import { DOCUMENT_CHANGE_TYPE } from "../reactor-interop.js";
import { withRequestDeadline, type GraphQLFetch } from "./transport.js";
import { remoteOperationToLocal } from "../remote-controller/utils.js";
import type {
  IReactorBrowserClient,
  IReactorBrowserReadClient,
  IReactorBrowserWriteClient,
} from "../types/reactor-browser-client.js";
import {
  isoStringFromDateTime,
  phDocumentFromGetDocument,
  phDocumentFromMutation,
} from "./adapter.js";
import {
  ambientRenownTokenProvider,
  makeAuthMiddleware,
  type BearerTokenProvider,
} from "./auth.js";
import {
  readCreateProtocolVersions,
  readCreateSignaturePolicy,
} from "./create-defaults.js";
import {
  GraphQLDriveNodeSource,
  GraphQLDriveReadClient,
} from "./drive-nodes.js";
import {
  BatchJobFailedError,
  GraphQLOperationNotSupportedError,
  GraphQLWrongBackendError,
  queriesUnknownArgument,
  queriesUnknownField,
} from "./errors.js";
import {
  GetDocumentAtConsistencyDocument,
  MutateDocumentWithOperationsDocument,
  type GetDocumentAtConsistencyResult,
  type GetDocumentAtConsistencyVariables,
  type MutateDocumentWithOperationsResult,
  type MutateDocumentWithOperationsVariables,
} from "./operations.js";
import { prepareSignedActions, signStampedAction } from "./signing.js";
import { graphQLModelIndexes, indexResponseError } from "./model-indexes.js";
import { resolveDocumentModelModule } from "./static-package-manager.js";
import {
  addRelationshipAction,
  deleteDocumentAction,
  removeRelationshipAction,
} from "./system-actions.js";
import {
  describeGraphQLDocument,
  SubgraphSdkRegistry,
  type GraphQLRequestOptions,
  type SubgraphSdkFactory,
  type TypedGraphQLDocument,
} from "./subgraph.js";
import {
  createJobChangesSocket,
  isAuthRefusalClose,
  makeAuthConnection,
  startDocumentChangesSubscription,
  subscriptionsUrlFromGraphqlUrl,
  type DocumentChangesEventPayload,
  type IJobChangesSocket,
} from "./subscriptions.js";
import {
  GraphQLJobWriteHandle,
  GraphQLSettledWriteHandle,
  settlesGraphQLJobStage,
  type GraphQLHandleReader,
  type GraphQLJobStage,
} from "./write-handles.js";

/** A call the client asks {@link GraphQLReactorClientOptions.driveIdFor} about. */
export type DriveIdCall = {
  readonly method:
    | "create"
    | "execute"
    | "executeBatch"
    | "deleteDocument"
    | "find";
  readonly documentId?: string;
  readonly parentId?: string;
  readonly jobs?: readonly { readonly documentId: string }[];
};

export type GraphQLReactorClientOptions = {
  /** The Switchboard GraphQL endpoint, e.g. `http://localhost:4001/graphql`. */
  url: string;

  /**
   * A pre-built SDK to use instead of the transport derived from `url`.
   * Mainly a test seam.
   *
   * A client built this way carries no auth middleware and no 421 mapping:
   * the injected SDK owns its own transport, and therefore its own headers
   * and transport errors.
   */
  graphqlClient?: ReactorGraphQLClient;

  /**
   * Resolves the bearer token sent with every request, per request.
   *
   * Defaults to {@link ambientRenownTokenProvider}, i.e. the token of the
   * logged-in Renown user, or none when nobody is logged in.
   */
  tokenProvider?: BearerTokenProvider;

  /**
   * The Switchboard GraphQL subscriptions endpoint, e.g.
   * `ws://localhost:4001/graphql/subscriptions`.
   *
   * Defaults to the endpoint derived from `url` by
   * {@link subscriptionsUrlFromGraphqlUrl}.
   */
  subscriptionsUrl?: string;

  /**
   * Whether server-pushed changes are delivered to subscribers.
   *
   * On by default: the first `subscribe` call opens a websocket and every
   * change the Switchboard reports is emitted to matching subscribers, so
   * documents another user, tab or processor writes invalidate the cache.
   *
   * Set it to `false` where there is no websocket to talk to. The client then
   * only emits the changes it made itself.
   */
  realtime?: boolean;

  /**
   * The document model modules used to sign a batch of two or more actions.
   *
   * Signing action N+1 needs the state action N leaves behind, and only the
   * document's own reducer can predict it - so a batch is signable only when
   * the module matching the document's type AND its exact
   * `state.document.version` is here. One action needs no prediction and is
   * signed without any of this.
   *
   * An array is read once, when the client is built; a function is called at
   * every batch, for a registry that gains models later. Below
   * `GraphQLReactorProvider` this is its `documentModels` prop; a client
   * constructed directly passes its own.
   */
  documentModels?:
    | readonly DocumentModelModule<any>[]
    | (() => readonly DocumentModelModule<any>[]);

  /**
   * Signs the actions this client pushes, instead of the logged-in Renown user.
   *
   * Left out - the normal case - the signer is resolved per push from
   * `window.ph.renown`, so a page signs as whoever is logged in and pushes
   * unsigned when nobody is. Set it where there is no Renown to read: tests,
   * scripts, and integration suites that must sign deterministically. A
   * function is called per push, and pushes unsigned when it returns
   * `undefined`; it may resolve the signer asynchronously (one that must
   * first ask whom it signs for).
   *
   * With a signer, `create` builds and signs the document's creation itself
   * (filed under a drive as the in-process client files it) and submits it
   * through `executeBatch`, and `deleteDocument` sends the signer's own
   * DELETE_DOCUMENT, so the Switchboard signs none of a caller's actions.
   */
  signer?: ISigner | (() => ISigner | undefined | Promise<ISigner | undefined>);

  /**
   * Names the drive a call belongs to when the client cannot prove it itself,
   * for its `Drive-Id` header; `undefined` sends none. Return only a drive id
   * the caller knows: a Switchboard that does not own it answers 421. Where
   * the client has proof of its own and the two disagree, the proof is sent.
   */
  driveIdFor?: (call: DriveIdCall) => string | undefined;

  /**
   * Bounds each HTTP request, headers through body, in milliseconds; a request
   * past it rejects with a `TimeoutError`. Unset, requests are unbounded.
   */
  requestTimeoutMs?: number;

  /**
   * Bounds an `executeBatch` request in place of `requestTimeoutMs`. The
   * mutation answers once its jobs are readable, and it has no form that does
   * not wait, so one request lasts as long as the write does.
   */
  batchRequestTimeoutMs?: number;

  /** The `fetch` every HTTP request goes through; the global one by default. */
  fetch?: GraphQLFetch;
};

// Always known here, so a light client can head a drive without registering it.
const BUILT_IN_MODELS = [
  driveDocumentModelModule as unknown as DocumentModelModule,
];

/** reactor-drive's document type and file relationship, as it names them. */
const REACTOR_DRIVE_TYPE = "powerhouse/reactor-drive";
const DRIVE_CHILD_TYPE = "drive/child";

/** Paging defaults, matching the reactor's own client. */
const defaultPaging: PagingOptions = { cursor: "0", limit: 100 };

const JOB_POLL_INTERVAL_MS = 250;

/** The first `jobStatus` poll of a write handle's stage wait, doubling from here. */
const STAGE_POLL_START_MS = 25;

/**
 * The longest a stage wait sleeps between `jobStatus` polls while the
 * `jobChanges` subscription is up: the subscription wakes it early, and the
 * poll is the safety net for an event that raced the subscription.
 */
const STAGE_POLL_REALTIME_MAX_MS = 1000;

/** A registered `subscribe` call. */
type ChangeListener = {
  search: SearchFilter;
  callback: (event: DocumentChangeEvent) => void;
};

/**
 * The marker {@link isGraphQLReactorClient} looks for.
 *
 * A page can end up with two copies of this module - an app that bundles a
 * package carrying its own copy, or a dev server that hot-replaced it - and
 * then `instanceof` compares an instance against the other copy's class object
 * and answers `false`. A branded property survives both.
 */
const graphQLReactorClientBrand = "__powerhouseGraphQLReactorClient" as const;

/** The read half of {@link GraphQLReactorClient}: the hooks' reads plus `drives`. */
export interface GraphQLReactorReadClient
  extends IReactorBrowserReadClient, IModelIndexClient {
  /** A drive's nodes from the node queries, for every drive type. */
  readonly drives: IDriveReadClient;
}

/**
 * The write half of {@link GraphQLReactorClient}: the hooks' writes plus
 * `rename` and the relationship writes, each a client-signed action over
 * `executeAsync`, and filing a new document in a drive (`drives.addFile`).
 */
export interface GraphQLReactorWriteClient
  extends
    IReactorBrowserWriteClient,
    Required<Pick<IReactorWriteClient, "combineWriteTokens">>,
    Pick<
      IReactorWriteClient,
      "rename" | "addRelationship" | "removeRelationship"
    > {
  readonly drives: Pick<IDriveWriteClient, "addFile">;
}

/**
 * A light implementation of {@link IReactorBrowserClient} that talks plain
 * GraphQL to a Switchboard, with no reactor in the bundle.
 *
 * It fills the same `window.ph` slots the full in-browser reactor client fills,
 * so the reactor-browser hooks cannot tell the two apart.
 */
export class GraphQLReactorClient
  implements IReactorBrowserClient, IModelIndexClient
{
  /** See {@link isGraphQLReactorClient}. */
  readonly [graphQLReactorClientBrand] = true;

  private readonly sdk: ReactorGraphQLClient;
  /** For `executeBatch`, the one write a request waits for: see {@link batchRequestTimeoutMs}. */
  private readonly batchSdk: ReactorGraphQLClient;
  private readonly subgraphs: SubgraphSdkRegistry;
  private readonly listeners: ChangeListener[] = [];
  private readonly tokenProvider: BearerTokenProvider;
  private readonly subscriptionsUrl: string | undefined;
  private readonly documentModels: () => readonly DocumentModelModule<any>[];
  private readonly resolveSigner: () => Promise<ISigner | undefined>;
  private readonly driveIdFor: GraphQLReactorClientOptions["driveIdFor"];
  private readonly undoRedoChains = new Map<string, Promise<unknown>>();
  private stopRealtime: (() => void) | undefined;
  private realtimeStarted = false;
  private realtimeGeneration = 0;
  private realtimeErrorLogged = false;
  /** Whether the last socket died because the Switchboard refused its credentials. */
  private realtimeRefusedCredentials = false;
  /** The socket write handles wait on; opened by the first stage wait. */
  private jobSocket: IJobChangesSocket | undefined;
  /** Set once the `jobChanges` subscription failed; stage waits then only poll. */
  private jobRealtimeBroken = false;
  /** Set once the Switchboard refused the `document` query's `consistency` argument. */
  private consistencyUnsupported = false;
  private readonly driveNodes: GraphQLDriveNodeSource;
  private readonly indexSubscriptions = new Set<() => void>();
  private barrierCapabilities?: {
    route: string | undefined;
    job: boolean;
    mutations: ReadonlySet<string>;
  };

  readonly queryIndex: IModelIndexClient["queryIndex"];
  readonly inspectIndexes: IModelIndexClient["inspectIndexes"];
  readonly explainIndex: IModelIndexClient["explainIndex"];
  readonly subscribeIndex: IModelIndexClient["subscribeIndex"];

  /**
   * The read half: the reads the hooks make. Every method is this client's
   * own; nothing that writes is reachable from it.
   */
  readonly read: GraphQLReactorReadClient;

  /**
   * The write half. `execute` submits through `executeAsync` and hands back a
   * handle whose `written` and `readable` resolve from `jobStatus`, woken by
   * the `jobChanges` subscription when realtime is on, and whose `document()`
   * runs the `document` query bounded by the receipt's token. `rename`,
   * `addRelationship` and `removeRelationship` are `execute`s of the action
   * the in-process client would sign. `create` and `deleteDocument` have no
   * asynchronous mutation: they run the synchronous ones and hand back a
   * settled handle.
   */
  readonly write: GraphQLReactorWriteClient;

  constructor(options: GraphQLReactorClientOptions) {
    this.tokenProvider = options.tokenProvider ?? ambientRenownTokenProvider;
    // An array is copied, not held: the caller's array must not be able to
    // change which reducer a later batch is signed with.
    const models = options.documentModels;
    if (typeof models === "function") {
      this.documentModels = models;
    } else {
      const copied = [...(models ?? [])];
      this.documentModels = () => copied;
    }
    const signer = options.signer;
    const resolve =
      typeof signer === "function"
        ? signer
        : signer
          ? () => signer
          : ambientRenownSigner;
    this.resolveSigner = async () => resolve();
    this.driveIdFor = options.driveIdFor;
    this.subscriptionsUrl =
      options.realtime === false
        ? undefined
        : (options.subscriptionsUrl ??
          subscriptionsUrlFromGraphqlUrl(options.url));

    // The middleware wraps the generated SDK methods AND `RunDocument`, so the
    // hand-authored mutation is authenticated by the same code path.
    const middleware = withWrongBackendErrors(
      makeAuthMiddleware(this.tokenProvider, { url: options.url }),
    );
    const fetch =
      options.requestTimeoutMs === undefined
        ? options.fetch
        : withRequestDeadline(options.requestTimeoutMs, options.fetch);
    this.sdk =
      options.graphqlClient ??
      createClient(new GraphQLClient(options.url, { fetch }), middleware);
    this.batchSdk =
      options.graphqlClient !== undefined ||
      options.batchRequestTimeoutMs === undefined
        ? this.sdk
        : createClient(
            new GraphQLClient(options.url, {
              fetch: withRequestDeadline(
                options.batchRequestTimeoutMs,
                options.fetch,
              ),
            }),
            middleware,
          );
    // Subgraph transports are always derived from `url` and always carry auth,
    // including when the reactor SDK above was injected: an injected SDK is a
    // test seam that owns its own transport, not a second endpoint.
    this.subgraphs = new SubgraphSdkRegistry(options.url, middleware, fetch);
    this.driveNodes = new GraphQLDriveNodeSource(this.sdk, driveIdHeaders);
    const indexes = graphQLModelIndexes(this.sdk, {
      url: this.subscriptionsUrl,
      tokenProvider: this.tokenProvider,
      subscriptions: this.indexSubscriptions,
    });
    this.queryIndex = indexes.queryIndex.bind(indexes);
    this.inspectIndexes = indexes.inspectIndexes.bind(indexes);
    this.explainIndex = indexes.explainIndex.bind(indexes);
    this.subscribeIndex = indexes.subscribeIndex.bind(indexes);
    this.read = Object.assign(
      new GraphQLReadHalf(this, this.driveNodes),
      indexes,
    );
    this.write = {
      combineWriteTokens: (tokens, signal) =>
        this.combineWriteTokens(tokens, signal),
      execute: (documentIdentifier, branch, actions, signal) =>
        this.submitExecute(documentIdentifier, branch, actions, signal),
      create: (document, parentIdentifier, signal) =>
        this.submitCreate(document, parentIdentifier, signal),
      deleteDocument: (identifier, propagate, signal) =>
        this.submitDeleteDocument(identifier, propagate, signal),
      drives: {
        addFile: (driveIdentifier, document, parentFolder, signal) =>
          this.addFileToDrive(driveIdentifier, document, parentFolder, signal),
      },
      rename: (documentIdentifier, name, branch = "main", signal) =>
        this.submitExecute(
          documentIdentifier,
          branch,
          [actions.setName(name)],
          signal,
        ),
      addRelationship: (
        sourceIdentifier,
        targetIdentifier,
        relationshipType,
        metadata,
        branch = "main",
        signal,
      ) =>
        this.submitRelationship(
          sourceIdentifier,
          targetIdentifier,
          branch,
          (sourceId, targetId) =>
            addRelationshipAction(
              sourceId,
              targetId,
              relationshipType,
              metadata,
            ),
          signal,
        ),
      removeRelationship: (
        sourceIdentifier,
        targetIdentifier,
        relationshipType,
        branch = "main",
        signal,
      ) =>
        this.submitRelationship(
          sourceIdentifier,
          targetIdentifier,
          branch,
          (sourceId, targetId) =>
            removeRelationshipAction(sourceId, targetId, relationshipType),
          signal,
        ),
    };
  }

  /**
   * The Switchboard's drive node queries as a node source, for every drive
   * type. `read.drives` answers from it.
   */
  nodeSource(): IDriveNodeSource {
    return this.driveNodes;
  }

  /**
   * Reads a document. With a consistency token that names any coordinate, the
   * Switchboard waits until its read models hold them; one without the
   * `document` query's `consistency` argument is read without it, which after
   * a write's `readable` stage still sees the write on a single node.
   */
  async get<TDocument extends PHDocument>(
    identifier: string,
    view?: ViewFilter,
    signal?: AbortSignal,
    consistencyToken?: ConsistencyToken,
  ): Promise<TDocument> {
    const viewInput = viewFilterInputFromViewFilter(view);
    const result =
      consistencyToken && consistencyToken.coordinates.length > 0
        ? await this.getDocumentAtConsistency(
            identifier,
            viewInput,
            consistencyToken,
            signal,
          )
        : await this.sdk.GetDocument(
            { idOrSlug: identifier, view: viewInput },
            undefined,
            signal,
          );

    const document = result.document;
    if (!document) {
      throw new Error(`Document not found: ${identifier}`);
    }

    return phDocumentFromGetDocument<TDocument>(
      document.document,
      view?.branch,
    );
  }

  /**
   * Reads documents by id, in the order given; throws if any is missing. Each
   * chunk of {@link GET_MANY_CHUNK_SIZE} ids is one request holding an aliased
   * `document` field per id, with the selection and arguments `get` sends.
   */
  async getMany<TDocument extends PHDocument>(
    documentIds: string[],
    view?: ViewFilter,
    signal?: AbortSignal,
    consistencyToken?: ConsistencyToken,
  ): Promise<TDocument[]> {
    const viewInput = viewFilterInputFromViewFilter(view);
    const token =
      consistencyToken && consistencyToken.coordinates.length > 0
        ? consistencyToken
        : undefined;
    const chunks: string[][] = [];
    for (let i = 0; i < documentIds.length; i += GET_MANY_CHUNK_SIZE) {
      chunks.push(documentIds.slice(i, i + GET_MANY_CHUNK_SIZE));
    }
    const pages = await Promise.all(
      chunks.map((chunk) =>
        this.getDocumentChunk(chunk, viewInput, token, signal),
      ),
    );
    return pages
      .flat()
      .map((document) =>
        phDocumentFromGetDocument<TDocument>(document, view?.branch),
      );
  }

  /** One chunk of `getMany`, with the `consistency` argument while the Switchboard accepts it. */
  private async getDocumentChunk(
    identifiers: string[],
    view: ViewFilterInput | undefined,
    token: ConsistencyToken | undefined,
    signal: AbortSignal | undefined,
  ): Promise<PhDocumentFieldsFragment[]> {
    if (token && !this.consistencyUnsupported) {
      try {
        return await this.runGetDocuments(
          identifiers,
          view,
          consistencyInputFromToken(token),
          signal,
        );
      } catch (error) {
        if (!refusesConsistencyArgument(error)) {
          throw error;
        }
        this.consistencyUnsupported = true;
      }
    }
    return this.runGetDocuments(identifiers, view, undefined, signal);
  }

  private async runGetDocuments(
    identifiers: string[],
    view: ViewFilterInput | undefined,
    consistency: GetDocumentAtConsistencyVariables["consistency"] | undefined,
    signal: AbortSignal | undefined,
  ): Promise<PhDocumentFieldsFragment[]> {
    const variables: Record<string, unknown> = { view };
    const definitions = ["$view: ViewFilterInput"];
    let consistencyArgument = "";
    if (consistency) {
      variables.consistency = consistency;
      definitions.push("$consistency: ConsistencyTokenInput");
      consistencyArgument = ", consistency: $consistency";
    }
    const fields = identifiers.map((identifier, i) => {
      variables[`id${i}`] = identifier;
      definitions.push(`$id${i}: String!`);
      return `d${i}: document(idOrSlug: $id${i}, view: $view${consistencyArgument}) { document { ...PHDocumentFields } childIds }`;
    });
    const query = [
      `query GetDocuments(${definitions.join(", ")}) {`,
      ...fields,
      "}",
      PH_DOCUMENT_FIELDS_SOURCE,
    ].join("\n");
    const data = await this.sdk.RunDocument<
      Record<string, GetDocumentQuery["document"]>
    >({
      operationName: "GetDocuments",
      operationType: "query",
      document: query,
      variables,
      signal,
    });
    return identifiers.map((identifier, i) => {
      const result = data[`d${i}`];
      if (!result) {
        throw new Error(`Document not found: ${identifier}`);
      }
      return result.document;
    });
  }

  /**
   * Whether the Switchboard would serve the document to this client's caller,
   * from its `documentServed` query: the same read gate `find` passes. Absent
   * or withheld is `false`; a failure to decide throws.
   *
   * A point-in-time view throws {@link GraphQLOperationNotSupportedError}, as
   * does a Switchboard without the query.
   */
  async isServed(
    identifier: string,
    view?: ViewFilter,
    signal?: AbortSignal,
  ): Promise<boolean> {
    const viewInput = viewFilterInputFromViewFilter(view);
    try {
      const result = await this.sdk.GetDocumentServed(
        { idOrSlug: identifier, view: viewInput },
        undefined,
        signal,
      );
      return result.documentServed;
    } catch (error) {
      if (queriesUnknownField(error, "documentServed")) {
        throw new GraphQLOperationNotSupportedError(
          "isServed",
          "the Switchboard predates the documentServed query",
        );
      }
      throw error;
    }
  }

  async getOperations(
    documentIdentifier: string,
    view?: ViewFilter,
    filter?: OperationFilter,
    paging?: PagingOptions,
    signal?: AbortSignal,
  ): Promise<PagedResults<Operation>> {
    const viewInput = viewFilterInputFromViewFilter(view);
    const operationsFilter: OperationsFilterInput = {
      documentIdOrSlug: documentIdentifier,
      branch: viewInput?.branch,
      scopes: viewInput?.scopes,
      actionTypes: filter?.actionTypes,
      timestampFrom: filter?.timestampFrom,
      timestampTo: filter?.timestampTo,
      sinceRevision: filter?.sinceRevision,
    };
    const result = await this.sdk.GetDocumentOperations(
      { filter: operationsFilter, paging: pagingInputFromPaging(paging) },
      undefined,
      signal,
    );

    const page = result.documentOperations;
    const nextCursor = page.hasNextPage
      ? (page.cursor ?? undefined)
      : undefined;
    const effectivePaging = paging ?? defaultPaging;

    return {
      results: page.items.map((item) => remoteOperationToLocal(item)),
      options: effectivePaging,
      nextCursor,
      next: nextCursor
        ? () =>
            this.getOperations(
              documentIdentifier,
              view,
              filter,
              { cursor: nextCursor, limit: effectivePaging.limit },
              signal,
            )
        : undefined,
    };
  }

  /**
   * Filters documents by criteria over the Switchboard's `findDocuments` query.
   *
   * The query filters by `type` and `parentId` only, at head. A search naming
   * `ids` or `slugs` (present, whatever its length) and a point-in-time view are
   * each by-contract limitations the query cannot express -- running it anyway
   * would return every document instead of the named ones, or head instead of
   * the asked-for revision, a silently wrong answer. {@link findIsServableOverGraphQL}
   * is the single predicate that decides this, and an unservable `find` throws
   * {@link GraphQLOperationNotSupportedError}. Drive enumeration itself filters
   * by `type` at head, which is served.
   */
  async find<TDocument extends PHDocument = PHDocument>(
    search: SearchFilter,
    view?: ViewFilter,
    paging?: PagingOptions,
    signal?: AbortSignal,
  ): Promise<PagedResults<TDocument>> {
    if (!findIsServableOverGraphQL(search, view)) {
      throw new GraphQLOperationNotSupportedError(
        "find",
        searchNamesIdentifiers(search)
          ? "it cannot filter by ids or slugs: the Switchboard findDocuments query filters only by type and parentId"
          : "point-in-time views are not supported by GraphQLReactorClient",
      );
    }

    const viewInput = viewFilterInputFromViewFilter(view);
    const effectivePaging = paging ?? defaultPaging;
    const result = await this.sdk.FindDocuments(
      {
        search: { type: search.type, parentId: search.parentId },
        view: viewInput,
        paging: pagingInputFromPaging(effectivePaging),
      },
      search.parentId === undefined
        ? undefined
        : this.driveIdHeaders({ method: "find", parentId: search.parentId }),
      signal,
    );

    return this.toDocumentResults<TDocument>(
      result.findDocuments,
      effectivePaging,
      view?.branch,
      (cursor, limit) =>
        this.find<TDocument>(search, view, { cursor, limit }, signal),
    );
  }

  async getOutgoingRelationships(
    sourceIdentifier: string,
    relationshipType: string,
    view?: ViewFilter,
    paging?: PagingOptions,
    signal?: AbortSignal,
  ): Promise<PagedResults<PHDocument>> {
    const viewInput = viewFilterInputFromViewFilter(view);
    const result = await this.sdk.GetDocumentOutgoingRelationships(
      {
        sourceIdOrSlug: sourceIdentifier,
        relationshipType,
        view: viewInput,
        paging: pagingInputFromPaging(paging),
      },
      undefined,
      signal,
    );

    return this.toDocumentResults(
      result.documentOutgoingRelationships,
      paging ?? defaultPaging,
      view?.branch,
      (cursor, limit) =>
        this.getOutgoingRelationships(
          sourceIdentifier,
          relationshipType,
          view,
          { cursor, limit },
          signal,
        ),
    );
  }

  async getIncomingRelationships(
    targetIdentifier: string,
    relationshipType: string,
    view?: ViewFilter,
    paging?: PagingOptions,
    signal?: AbortSignal,
  ): Promise<PagedResults<PHDocument>> {
    const viewInput = viewFilterInputFromViewFilter(view);
    const result = await this.sdk.GetDocumentIncomingRelationships(
      {
        targetIdOrSlug: targetIdentifier,
        relationshipType,
        view: viewInput,
        paging: pagingInputFromPaging(paging),
      },
      undefined,
      signal,
    );

    return this.toDocumentResults(
      result.documentIncomingRelationships,
      paging ?? defaultPaging,
      view?.branch,
      (cursor, limit) =>
        this.getIncomingRelationships(
          targetIdentifier,
          relationshipType,
          view,
          { cursor, limit },
          signal,
        ),
    );
  }

  async getOutgoingRelationshipEdges(
    sourceIdentifier: string,
    relationshipType?: string,
    view?: ViewFilter,
    paging?: PagingOptions,
    signal?: AbortSignal,
  ): Promise<PagedResults<DocumentRelationship>> {
    const viewInput = viewFilterInputFromViewFilter(view);
    const result = await this.sdk.GetDocumentOutgoingRelationshipEdges(
      {
        sourceIdOrSlug: sourceIdentifier,
        relationshipType,
        view: viewInput,
        paging: pagingInputFromPaging(paging),
      },
      undefined,
      signal,
    );

    return this.toRelationshipResults(
      result.documentOutgoingRelationshipEdges,
      paging ?? defaultPaging,
      (cursor, limit) =>
        this.getOutgoingRelationshipEdges(
          sourceIdentifier,
          relationshipType,
          view,
          { cursor, limit },
          signal,
        ),
    );
  }

  async getIncomingRelationshipEdges(
    targetIdentifier: string,
    relationshipType?: string,
    view?: ViewFilter,
    paging?: PagingOptions,
    signal?: AbortSignal,
  ): Promise<PagedResults<DocumentRelationship>> {
    const viewInput = viewFilterInputFromViewFilter(view);
    const result = await this.sdk.GetDocumentIncomingRelationshipEdges(
      {
        targetIdOrSlug: targetIdentifier,
        relationshipType,
        view: viewInput,
        paging: pagingInputFromPaging(paging),
      },
      undefined,
      signal,
    );

    return this.toRelationshipResults(
      result.documentIncomingRelationshipEdges,
      paging ?? defaultPaging,
      (cursor, limit) =>
        this.getIncomingRelationshipEdges(
          targetIdentifier,
          relationshipType,
          view,
          { cursor, limit },
          signal,
        ),
    );
  }

  /**
   * Creates `document`, under `parentIdentifier` when given.
   *
   * With a signer the creation is built and signed here, as the in-process
   * client builds it, and submitted through `executeBatch`; the Switchboard
   * signs none of it. Under a drive it is filed there as the in-process
   * client's `drives.addFile` files it (see {@link createInDrive}). A create
   * under a parent the Switchboard does not find, and a create without a
   * signer, run the Switchboard's `createDocument`, which signs itself.
   */
  async create<TDocument extends PHDocument = PHDocument>(
    document: PHDocument,
    parentIdentifier?: string,
    signal?: AbortSignal,
  ): Promise<TDocument> {
    return (
      await this.createWithReceipt<TDocument>(
        document,
        parentIdentifier,
        signal,
      )
    ).document;
  }

  private async createWithReceipt<TDocument extends PHDocument>(
    document: PHDocument,
    parentIdentifier?: string,
    signal?: AbortSignal,
  ): Promise<Created<TDocument>> {
    const signer = await this.resolveSigner();
    if (signer) {
      const parent =
        parentIdentifier === undefined
          ? undefined
          : await this.headOf(parentIdentifier, signal);
      // A parent the Switchboard does not hold is left to its
      // `createDocument`, which refuses it: a 421 for a drive served elsewhere.
      if (parent && isDriveType(parent.documentType)) {
        return this.createInDrive<TDocument>(
          document,
          parent,
          undefined,
          signer,
          signal,
        );
      }
      if (parentIdentifier === undefined || parent) {
        return this.createSigned<TDocument>(
          document,
          parentIdentifier,
          parent?.id,
          signer,
          signal,
        );
      }
    }
    // A new top-level drive is pinned to the backend its own id routes to;
    // under a parent it goes where the parent is, which only the hook knows.
    const variables = { document, parentIdOrSlug: parentIdentifier };
    const creatingDrive =
      isDrive(document) && parentIdentifier === undefined
        ? document.header.id
        : undefined;
    const headers = this.driveIdHeaders(
      {
        method: "create",
        documentId: document.header.id || undefined,
        parentId: parentIdentifier,
      },
      creatingDrive,
    );
    const receipt = (await this.supportsCreationBarrier(
      signal,
      headers,
      creatingDrive,
      "createDocumentWithBarrier",
    ))
      ? (await this.sdk.CreateDocumentWithBarrier(variables, headers, signal))
          .createDocumentWithBarrier
      : {
          document: (await this.sdk.CreateDocument(variables, headers, signal))
            .createDocument,
          indexBarrier: null,
        };
    const created = phDocumentFromGetDocument<TDocument>(receipt.document);
    this.emitChange({
      type: DOCUMENT_CHANGE_TYPE.Created,
      documents: [created],
    });
    return { document: created, token: tokenFromBarrier(receipt.indexBarrier) };
  }

  /**
   * The signed creation of `document`: its CREATE_DOCUMENT and
   * UPGRADE_DOCUMENT and, under a parent, the parent's ADD_RELATIONSHIP (it
   * lands in the parent's log, and is signed for it), in the one job the
   * Switchboard takes for a create. The slug is checked as the Switchboard's
   * `createDocument` checks it.
   */
  private async createSigned<TDocument extends PHDocument>(
    document: PHDocument,
    parentIdentifier: string | undefined,
    parentId: string | undefined,
    signer: ISigner,
    signal?: AbortSignal,
  ): Promise<Created<TDocument>> {
    const documentId = document.header.id;
    const branch = document.header.branch || "main";
    await this.assertSlugAvailable(document.header.slug, documentId, signal);
    const protocolVersions = await createVersionsOf(
      document,
      (options) => this.getCreateProtocolVersions(options, signal),
      parentIdentifier,
    );
    const { jobs: settled } = await this.executeBatchAs(
      {
        jobs: [
          {
            key: "create",
            documentId,
            scope: "document",
            branch,
            actions: [
              ...creationActions(document, protocolVersions),
              ...(parentId
                ? [addRelationshipAction(parentId, documentId, "child")]
                : []),
            ],
            dependsOn: [],
          },
        ],
      },
      signer,
      signal,
      // A new top-level drive is pinned to the backend its own id routes to.
      isDrive(document) && parentIdentifier === undefined
        ? { driveId: documentId, creating: true }
        : undefined,
    );
    const token = creationToken(settled);
    return {
      document: await this.get<TDocument>(
        documentId,
        { branch },
        signal,
        token,
      ),
      token,
    };
  }

  /**
   * Files a new document in a drive, every action signed here, as the
   * in-process client's `drives.addFile` files it. A document drive: the
   * create with the drive's `child` relationship, then, once it landed, the
   * drive's ADD_FILE, so the drive never names a file whose create failed. A
   * reactor drive: the create with its `drive/child` relationship, which
   * carries the parent folder. Every request names the drive's backend.
   */
  private async createInDrive<TDocument extends PHDocument>(
    document: PHDocument,
    drive: { id: string; documentType: string },
    parentFolder: string | undefined,
    signer: ISigner | undefined,
    signal?: AbortSignal,
  ): Promise<Created<TDocument>> {
    const documentId = document.header.id;
    const branch = document.header.branch || "main";
    await this.assertSlugAvailable(document.header.slug, documentId, signal);
    const protocolVersions = await createVersionsOf(
      document,
      (options) => this.getCreateProtocolVersions(options, signal),
      drive.id,
    );
    const link =
      drive.documentType === REACTOR_DRIVE_TYPE
        ? addRelationshipAction(drive.id, documentId, DRIVE_CHILD_TYPE, {
            kind: "file",
            parentFolderId: parentFolder ?? null,
            documentType: document.header.documentType,
          })
        : addRelationshipAction(drive.id, documentId, "child");
    const { jobs: settled } = await this.executeBatchAs(
      {
        jobs: [
          {
            key: "create",
            documentId,
            scope: "document",
            branch,
            actions: [...creationActions(document, protocolVersions), link],
            dependsOn: [],
          },
        ],
      },
      signer,
      signal,
      { driveId: drive.id, creating: false },
    );
    let token = creationToken(settled);
    if (drive.documentType !== REACTOR_DRIVE_TYPE) {
      const filed = await this.submitExecute(
        drive.id,
        "main",
        [
          addFile({
            id: documentId,
            name: document.header.name || documentId,
            documentType: document.header.documentType,
            ...(parentFolder ? { parentFolder } : {}),
          }),
        ],
        signal,
      );
      const receipt = await filed.readable;
      token = await this.combineWriteTokens(
        [token, receipt.token],
        signal,
        driveIdHeaders(drive.id),
      );
    }
    return {
      document: await this.get<TDocument>(
        documentId,
        { branch },
        signal,
        token,
      ),
      token,
    };
  }

  private async combineWriteTokens(
    tokens: readonly ConsistencyToken[],
    signal?: AbortSignal,
    headers?: Record<string, string>,
  ): Promise<ConsistencyToken> {
    signal?.throwIfAborted();
    if (tokens.length === 1) return tokens[0];
    const positions = combinedPositions(tokens);
    const references: string[] = [];
    for (const token of tokens) {
      if (!token.indexBarrier) return positions;
      references.push(token.indexBarrier);
    }
    if (!references.length) return positions;
    try {
      if (
        !(await this.supportsBarrier(signal, headers, "combineIndexBarriers"))
      )
        return positions;
      const { combineIndexBarriers } = await this.sdk.CombineIndexBarriers(
        { formatVersion: 1, references },
        headers,
        signal,
      );
      const proof = combineIndexBarriers.indexBarrier;
      if (typeof proof !== "string" || !proof.trim())
        throw new IndexQueryError("INDEX_UNAVAILABLE", true);
      return { ...positions, indexBarrier: proof };
    } catch (error) {
      signal?.throwIfAborted();
      if (isIndexError(error) && error.repair === "checkOutcome") throw error;
      throw new IndexQueryError("INDEX_UNAVAILABLE", true);
    }
  }

  /**
   * Files `document`, which this creates, in the drive `driveIdentifier`
   * names, under `parentFolder` when given, as {@link create} files one at a
   * drive's root; its actions are signed as every other write of this client
   * is. The handle's document is the new file. An identifier that names no
   * drive the Switchboard holds is left to its `createDocument`, which refuses
   * it.
   */
  async addFileToDrive(
    driveIdentifier: string,
    document: PHDocument,
    parentFolder?: string,
    signal?: AbortSignal,
  ): Promise<WriteHandle> {
    const drive = await this.headOf(driveIdentifier, signal);
    if (!drive || !isDriveType(drive.documentType)) {
      return this.submitCreate(document, driveIdentifier, signal);
    }
    const signer = await this.resolveSigner();
    const created = await this.createInDrive(
      document,
      drive,
      parentFolder,
      signer,
      signal,
    );
    return new GraphQLSettledWriteHandle(
      created.document.header.id,
      created.document.header.branch || "main",
      this.handleReader(created.document.header.id),
      created.token,
    );
  }

  /**
   * The id and type of the document `identifier` names, read from its
   * `document` scope, or `undefined` when the Switchboard does not find it.
   */
  private async headOf(
    identifier: string,
    signal: AbortSignal | undefined,
  ): Promise<{ id: string; documentType: string } | undefined> {
    let parent: { id: string; documentType: string } | undefined;
    try {
      const result = await this.sdk.GetDocument(
        {
          idOrSlug: identifier,
          view: { branch: "main", scopes: ["document"] },
        },
        undefined,
        signal,
      );
      parent = result.document?.document;
    } catch (error) {
      if (answersNotFound(error)) return undefined;
      throw error;
    }
    return parent && { id: parent.id, documentType: parent.documentType };
  }

  /** Refuses a slug another document holds, as `createDocument` does. */
  private async assertSlugAvailable(
    slug: string | undefined,
    documentId: string,
    signal: AbortSignal | undefined,
  ): Promise<void> {
    if (!slug || slug === documentId) return;
    // Asked first, so a free slug costs no NOT_FOUND on the Switchboard.
    let served: boolean | undefined;
    try {
      served = await this.isServed(slug, { branch: "main" }, signal);
    } catch (error) {
      if (!(error instanceof GraphQLOperationNotSupportedError)) throw error;
    }
    if (served === false) return;
    let holder: string | undefined;
    try {
      const result = await this.sdk.GetDocument(
        { idOrSlug: slug, view: { branch: "main", scopes: ["document"] } },
        undefined,
        signal,
      );
      holder = result.document?.document.id;
    } catch (error) {
      if (answersNotFound(error)) return;
      throw error;
    }
    if (holder && holder !== documentId) {
      throw new Error(
        `The slug "${slug}" is taken by document ${holder}; choose another.`,
      );
    }
  }

  /**
   * Pushes actions to the Switchboard and returns the updated document.
   *
   * The document is fetched first: the response is the baseline for the
   * `sinceRevision` filter that narrows the returned operations to the ones
   * this call appended, and it carries the state hash a signed action is
   * stamped with.
   *
   * The emitted `Updated` event carries the document's id, never the
   * identifier this was called with: subscribers - including `DocumentCache` -
   * work in id space.
   *
   * `IReactorClient.execute`'s trailing `subject` is deliberately not accepted
   * here. It names the subject a local read gate answers as, and this client
   * runs no gate: the Switchboard decides what to serve from the bearer on the
   * request. Declaring it would suggest a per-call choice that does not exist.
   */
  async execute<TDocument extends PHDocument>(
    documentIdentifier: string,
    branch: string,
    actions: Action[],
    signal?: AbortSignal,
  ): Promise<TDocument> {
    const document = await this.get(documentIdentifier, { branch }, signal);
    const preparedActions = await prepareActionsForPush(
      actions,
      document,
      this.documentModels(),
      await this.resolveSigner(),
      signal,
    );

    const variables: MutateDocumentWithOperationsVariables = {
      documentIdOrSlug: documentIdentifier,
      // Projected onto the fields the schema declares, so a stamped or signed
      // action does not carry a field the input rejects the whole request for.
      actions: preparedActions.map(toTransportAction),
      sinceRevision: sinceRevisionForActions(document, actions),
      scopes: scopesForActions(actions),
      branch,
    };
    const result =
      await this.sdk.RunDocument<MutateDocumentWithOperationsResult>({
        operationName: "MutateDocumentWithOperations",
        operationType: "mutation",
        document: MutateDocumentWithOperationsDocument,
        variables,
        requestHeaders: this.driveIdHeaders(
          { method: "execute", documentId: documentIdentifier },
          isDrive(document) ? document.header.id : undefined,
        ),
        signal,
      });

    const mutated = result.mutateDocument;
    const updated = phDocumentFromMutation<TDocument>(
      mutated,
      mutated.operations?.items ?? [],
      branch,
    );
    this.emitChange({
      type: DOCUMENT_CHANGE_TYPE.Updated,
      documents: [updated],
    });
    return updated;
  }

  /**
   * What `execute` writes, without waiting: returns the job once the Switchboard
   * holds it, so a write slower than one request's deadline still lands and is
   * reported. It is announced as the write half's `execute` announces it.
   */
  async executeAsync(
    documentIdentifier: string,
    branch: string,
    actions: Action[],
    signal?: AbortSignal,
  ): Promise<JobInfo> {
    const handle = await this.submitExecute(
      documentIdentifier,
      branch,
      actions,
      signal,
    );
    return handle.job;
  }

  /**
   * Undoes the last applied operation of `scope` under this client's own
   * signature: UNDO below base-reducer 3; on it, a RETRACT of the target the
   * Switchboard resolves with {@link undoRedoTargets}. One at a time per
   * document, scope and branch. A stale target is refused, not re-resolved.
   */
  undo<TDocument extends PHDocument = PHDocument>(
    documentIdentifier: string,
    scope: string = "global",
    branch: string = "main",
    signal?: AbortSignal,
  ): Promise<TDocument> {
    return this.undoOrRedo<TDocument>(
      "UNDO",
      documentIdentifier,
      scope,
      branch,
      signal,
    );
  }

  /** Redoes the last undo of `scope`; see {@link undo}. */
  redo<TDocument extends PHDocument = PHDocument>(
    documentIdentifier: string,
    scope: string = "global",
    branch: string = "main",
    signal?: AbortSignal,
  ): Promise<TDocument> {
    return this.undoOrRedo<TDocument>(
      "REDO",
      documentIdentifier,
      scope,
      branch,
      signal,
    );
  }

  /** Exact on base-reducer 3, from the targets the Switchboard resolves. */
  async undoRedoAvailability(
    documentIdentifier: string,
    scope: string = "global",
    branch: string = "main",
    signal?: AbortSignal,
  ): Promise<UndoRedoAvailability> {
    const { caps, document } = await this.undoCapabilities(
      documentIdentifier,
      branch,
      signal,
    );
    const targets = undoNeedsTargets(caps)
      ? await this.undoRedoTargets(
          documentIdentifier,
          scope,
          { branch },
          signal,
        )
      : undefined;
    // The Switchboard serves only the scopes the caller may read.
    return undoRedoAvailabilityOf(
      caps,
      targets,
      document.header.revision[scope] ?? 0,
      scope in document.state,
    );
  }

  /**
   * The rows a base-reducer 3 undo and redo would retract, resolved by the
   * Switchboard as the caller. A Switchboard without the query is refused
   * with {@link GraphQLOperationNotSupportedError}. `view.subject` is not
   * sent: the Switchboard reads the caller from the bearer.
   */
  async undoRedoTargets(
    documentIdentifier: string,
    scope: string = "global",
    view?: ViewFilter,
    signal?: AbortSignal,
  ): Promise<UndoRedoTargets> {
    try {
      const { undoRedoTargets } = await this.sdk.GetUndoRedoTargets(
        { documentIdOrSlug: documentIdentifier, scope, branch: view?.branch },
        undefined,
        signal,
      );
      return {
        ...(undoRedoTargets.undoTarget
          ? { undoTarget: undoRedoTargets.undoTarget }
          : {}),
        ...(undoRedoTargets.redoTarget
          ? { redoTarget: undoRedoTargets.redoTarget }
          : {}),
      };
    } catch (error) {
      if (queriesUnknownField(error, "undoRedoTargets")) {
        throw new GraphQLOperationNotSupportedError(
          "undoRedoTargets",
          "the Switchboard predates the undoRedoTargets query",
        );
      }
      throw error;
    }
  }

  private undoOrRedo<TDocument extends PHDocument>(
    type: "UNDO" | "REDO",
    documentIdentifier: string,
    scope: string,
    branch: string,
    signal: AbortSignal | undefined,
  ): Promise<TDocument> {
    return serializeByKey(
      this.undoRedoChains,
      JSON.stringify([documentIdentifier, scope, branch]),
      async () => {
        const { caps } = await this.undoCapabilities(
          documentIdentifier,
          branch,
          signal,
        );
        const targets = undoNeedsTargets(caps)
          ? await this.undoRedoTargets(
              documentIdentifier,
              scope,
              { branch },
              signal,
            )
          : undefined;
        return this.execute<TDocument>(
          documentIdentifier,
          branch,
          undoRedoActions(caps, type, scope, targets),
          signal,
        );
      },
      signal,
    );
  }

  /** An older Switchboard serves no header versions; then CREATE_DOCUMENT names them, else it is 1. */
  private async undoCapabilities(
    documentIdentifier: string,
    branch: string,
    signal: AbortSignal | undefined,
  ): Promise<{ caps: BaseReducerCapabilities; document: PHDocument }> {
    const document = await this.get(documentIdentifier, { branch }, signal);
    const { header } = document;
    const fromHeader = undoCapabilitiesOf(header);
    if (fromHeader) {
      return { caps: fromHeader, document };
    }
    const page = await this.getOperations(
      documentIdentifier,
      { branch, scopes: ["document"] },
      undefined,
      { cursor: "0", limit: 1 },
      signal,
    );
    const create = page.results.at(0)?.action;
    const input =
      create?.type === "CREATE_DOCUMENT"
        ? (create.input as Partial<CreateDocumentActionInput>)
        : undefined;
    return {
      caps: undoCapabilitiesOf(header, input) ?? capabilitiesOf(1),
      document,
    };
  }

  /**
   * Runs multiple mutation jobs in dependency order over the Switchboard's
   * `executeBatch` mutation and waits for all to settle, returning the result
   * shaped like `IReactor.executeBatch`'s so the reference `DriveClient`
   * consumes it unchanged.
   *
   * Not atomic: each job commits on its own and a failed job still releases
   * its dependents. A FAILED job throws {@link BatchJobFailedError}, naming the
   * first failed plan key and carrying every job's final state.
   *
   * Each job's actions are signed independently for the job's own
   * `(documentId, branch)` target -- the per-action signing the reactor's own
   * `signActions` does, not the batch state-prediction `execute` uses for a
   * multi-action push. A drive job such as `addFile`'s is `CREATE_DOCUMENT` +
   * `UPGRADE_DOCUMENT` + `ADD_RELATIONSHIP`, which the prediction path rejects
   * outright and which has no fetchable baseline to stamp against. The reactor
   * records but does not verify the stamped previous-state head, so signing
   * each action bare is exactly what the in-process `DriveClient` relies on.
   *
   * The mutation is synchronous server-side: a job it returns is already
   * settled, so {@link waitForJob} resolves from it without polling.
   */
  async executeBatch(
    request: BatchExecutionRequest,
    signal?: AbortSignal,
  ): Promise<BatchExecutionResult> {
    return this.executeBatchAs(request, await this.resolveSigner(), signal);
  }

  /** A signed batch may already know the drive that must receive it. */
  private async executeBatchAs(
    request: BatchExecutionRequest,
    signer: ISigner | undefined,
    signal?: AbortSignal,
    route?: { driveId: string; creating: boolean },
  ): Promise<BatchExecutionResult> {
    const jobInputs = await Promise.all(
      request.jobs.map(async (job, index) => {
        const documentId = await this.batchWriteTarget(
          job,
          request.jobs.slice(0, index),
          signer,
          signal,
        );
        const actions = await this.signBatchJobActions(
          { ...job, documentId },
          signer,
          signal,
        );
        return {
          key: job.key,
          documentIdOrSlug: documentId,
          scope: job.scope,
          branch: job.branch,
          actions: actions.map(toTransportAction),
          dependsOn: job.dependsOn,
        };
      }),
    );

    const headers = this.driveIdHeaders(
      {
        method: "executeBatch",
        jobs: jobInputs.map((job) => ({ documentId: job.documentIdOrSlug })),
      },
      route?.driveId,
    );
    const variables = { jobs: jobInputs };
    const result = (await this.supportsCreationBarrier(
      signal,
      headers,
      route?.creating ? route.driveId : undefined,
    ))
      ? await this.batchSdk.ExecuteBatchWithBarrier(variables, headers, signal)
      : await this.batchSdk.ExecuteBatch(variables, headers, signal);

    const jobs: Record<string, JobInfo> = {};
    for (const entry of result.executeBatch.jobs) {
      jobs[entry.key] = jobInfoFromGql(entry.job);
    }
    await this.announceBatch(request, jobs, signal);
    const failed = request.jobs.find(
      (job) => (jobs[job.key]?.status as string | undefined) === "FAILED",
    );
    if (failed) {
      throw new BatchJobFailedError(failed.key, jobs);
    }
    return { jobs };
  }

  private async supportsCreationBarrier(
    signal: AbortSignal | undefined,
    headers: Record<string, string> | undefined,
    creatingDrive: string | undefined,
    mutation?: "createDocumentWithBarrier",
  ): Promise<boolean> {
    try {
      return await this.supportsBarrier(signal, headers, mutation);
    } catch (error) {
      signal?.throwIfAborted();
      // Older shards reject the schema query until this drive exists. The
      // mutation has not been sent, and retains the original routing header.
      if (
        creatingDrive &&
        GraphQLWrongBackendError.isError(error) &&
        error.driveId === creatingDrive
      )
        return false;
      throw error;
    }
  }

  private async supportsBarrier(
    signal?: AbortSignal,
    headers?: Record<string, string>,
    mutation?:
      | "createDocumentWithBarrier"
      | "deleteDocumentWithBarrier"
      | "combineIndexBarriers",
  ): Promise<boolean> {
    if (typeof this.sdk.GetConsistencyTokenFields !== "function") return false;
    const route = headers?.[DRIVE_ID_HEADER];
    let capabilities = this.barrierCapabilities;
    if (!capabilities || capabilities.route !== route) {
      const { __type, mutations } = await this.sdk.GetConsistencyTokenFields(
        undefined,
        headers,
        signal,
      );
      capabilities = {
        route,
        job:
          __type?.fields?.some((field) => field.name === "indexBarrier") ??
          false,
        mutations: new Set(mutations?.fields?.map((field) => field.name)),
      };
      this.barrierCapabilities = capabilities;
    }
    return (
      capabilities.job && (!mutation || capabilities.mutations.has(mutation))
    );
  }

  /** The job as `jobStatus` reports it now; `undefined` when it reports none. */
  async getJob(
    jobId: string,
    signal?: AbortSignal,
  ): Promise<JobInfo | undefined> {
    const result = (await this.supportsBarrier(signal))
      ? await this.sdk.GetJobStatusWithBarrier({ jobId }, undefined, signal)
      : await this.sdk.GetJobStatus({ jobId }, undefined, signal);
    return result.jobStatus ? jobInfoFromGql(result.jobStatus) : undefined;
  }

  /** The job as `jobStatus` reports it now; throws when it reports none. */
  async getJobStatus(jobId: string, signal?: AbortSignal): Promise<JobInfo> {
    const job = await this.getJob(jobId, signal);
    if (!job) {
      throw new Error(`Job not found: ${jobId}`);
    }
    return job;
  }

  /** Polls `jobStatus` until the job is READ_READY or FAILED. */
  async waitForJob(
    jobOrId: string | JobInfo,
    signal?: AbortSignal,
  ): Promise<JobInfo> {
    if (typeof jobOrId !== "string" && isSettled(jobOrId)) {
      return jobOrId;
    }
    const jobId = typeof jobOrId === "string" ? jobOrId : jobOrId.id;
    for (;;) {
      const job = await this.getJobStatus(jobId, signal);
      if (isSettled(job)) {
        return job;
      }
      await delay(JOB_POLL_INTERVAL_MS, signal);
    }
  }

  /** See {@link readCreateSignaturePolicy}. */
  getCreateSignaturePolicy(): Promise<SignaturePolicy> {
    return readCreateSignaturePolicy(this.sdk);
  }

  /** See {@link readCreateProtocolVersions}; fitted to `documentModels`. */
  getCreateProtocolVersions(
    options: CreateProtocolVersionsOptions,
    signal?: AbortSignal,
  ): Promise<ProtocolVersions> {
    return readCreateProtocolVersions(
      this.sdk,
      options,
      this.documentModels(),
      signal,
    );
  }

  /** See {@link IReactorClient.newDocument}; the module comes from `documentModels`. */
  async newDocument<TDocument extends PHDocument = PHDocument>(
    documentType: string,
    options?: NewDocumentOptions,
    signal?: AbortSignal,
  ): Promise<TDocument> {
    const module = selectDocumentModelModule(
      [...this.documentModels(), ...BUILT_IN_MODELS],
      documentType,
      options?.documentModelVersion,
    );
    const [policy, versions] = await Promise.all([
      options?.signaturePolicy ?? this.getCreateSignaturePolicy(),
      this.getCreateProtocolVersions(
        { documentType, parentIdentifier: options?.parentIdentifier },
        signal,
      ),
    ]);
    return headNewDocument(module, options, policy, versions) as TDocument;
  }

  /**
   * Sets or, with `null`, clears the preferred editor as a client-signed
   * action, as the in-process client does.
   */
  setPreferredEditor(
    documentIdentifier: string,
    preferredEditor: string | null,
    branch: string = "main",
    signal?: AbortSignal,
  ): Promise<PHDocument> {
    return this.execute(
      documentIdentifier,
      branch,
      [actions.setPreferredEditor(preferredEditor)],
      signal,
    );
  }

  /**
   * Renames a document with a client-signed `SET_NAME`, as the in-process
   * client does: the write half's `rename`, read back once readable.
   */
  async rename(
    documentIdentifier: string,
    name: string,
    branch: string = "main",
    signal?: AbortSignal,
  ): Promise<PHDocument> {
    const handle = await this.write.rename(
      documentIdentifier,
      name,
      branch,
      signal,
    );
    return handle.document();
  }

  /**
   * Adds a relationship with a client-signed `ADD_RELATIONSHIP` on the
   * source, as the in-process client does: the write half's
   * `addRelationship`, resolving with the source once readable. The
   * Switchboard's own `addRelationship` mutation is not used: it signs with
   * the Switchboard's key.
   */
  async addRelationship(
    sourceIdentifier: string,
    targetIdentifier: string,
    relationshipType: string,
    metadata?: Record<string, unknown>,
    branch: string = "main",
    signal?: AbortSignal,
  ): Promise<PHDocument> {
    const handle = await this.write.addRelationship(
      sourceIdentifier,
      targetIdentifier,
      relationshipType,
      metadata,
      branch,
      signal,
    );
    return handle.document();
  }

  /**
   * Removes a relationship with a client-signed `REMOVE_RELATIONSHIP` on the
   * source; see {@link addRelationship}.
   */
  async removeRelationship(
    sourceIdentifier: string,
    targetIdentifier: string,
    relationshipType: string,
    branch: string = "main",
    signal?: AbortSignal,
  ): Promise<PHDocument> {
    const handle = await this.write.removeRelationship(
      sourceIdentifier,
      targetIdentifier,
      relationshipType,
      branch,
      signal,
    );
    return handle.document();
  }

  /** The `Drive-Id` header for a call: the client's own proof, else the hook's. */
  private driveIdHeaders(
    call: DriveIdCall,
    proven?: string,
  ): Record<string, string> | undefined {
    const hinted = this.driveIdFor?.(call);
    if (proven) {
      if (hinted && hinted !== proven) {
        logger.warn(
          "GraphQLReactorClient: driveIdFor named @hinted for @method, which belongs to drive @proven; sending the proven drive",
          hinted,
          call.method,
          proven,
        );
      }
      return driveIdHeaders(proven);
    }
    return hinted ? driveIdHeaders(hinted) : undefined;
  }

  /**
   * Emits the changes the batch's settled jobs made, as `create` and `execute`
   * do, so a cache is invalidated without a realtime socket. The documents a
   * job wrote to are its own and those its consistency token names.
   */
  private async announceBatch(
    request: BatchExecutionRequest,
    jobs: Record<string, JobInfo>,
    signal?: AbortSignal,
  ): Promise<void> {
    if (this.listeners.length === 0) {
      return;
    }
    type Written = { documentId: string; branch: string };
    const deleted = new Set<string>();
    const created = new Map<string, Written>();
    const touched = new Map<string, Written>();
    const keyOf = (written: Written) =>
      `${written.branch}\u0000${written.documentId}`;
    for (const job of request.jobs) {
      const info = jobs[job.key] as JobInfo | undefined;
      if (!info || (info.status as string) !== "READ_READY") continue;
      const types = new Set(job.actions.map((action) => action.type));
      if (types.has("DELETE_DOCUMENT")) {
        deleted.add(info.documentId);
        continue;
      }
      const own = { documentId: info.documentId, branch: job.branch };
      if (types.has("CREATE_DOCUMENT")) {
        created.set(keyOf(own), own);
      }
      touched.set(keyOf(own), own);
      for (const { documentId, branch } of info.consistencyToken.coordinates) {
        touched.set(keyOf({ documentId, branch }), { documentId, branch });
      }
    }

    for (const documentId of deleted) {
      this.emitChange({
        type: DOCUMENT_CHANGE_TYPE.Deleted,
        documents: [],
        context: { childId: documentId },
      });
    }

    const read = async ({ documentId, branch }: Written) => {
      try {
        return await this.get(documentId, { branch }, signal);
      } catch (error) {
        logger.warn(
          "GraphQLReactorClient: could not read @documentId on @branch to announce a batch change: @error",
          documentId,
          branch,
          error,
        );
        return undefined;
      }
    };
    const readAll = async (written: Written[]) =>
      (await Promise.all(written.map(read))).filter(
        (document) => document !== undefined,
      );
    // Read concurrently, emit in order: Created before Updated.
    const [createdDocuments, updatedDocuments] = await Promise.all([
      readAll([...created.values()].filter((w) => !deleted.has(w.documentId))),
      readAll(
        [...touched.entries()]
          .filter(([key, w]) => !deleted.has(w.documentId) && !created.has(key))
          .map(([, w]) => w),
      ),
    ]);
    if (createdDocuments.length > 0) {
      this.emitChange({
        type: DOCUMENT_CHANGE_TYPE.Created,
        documents: createdDocuments,
      });
    }
    if (updatedDocuments.length > 0) {
      this.emitChange({
        type: DOCUMENT_CHANGE_TYPE.Updated,
        documents: updatedDocuments,
      });
    }
  }

  /**
   * The id a job's actions are signed for: a signature covers the document id,
   * and the server resolves a slug before verifying. A document created by this
   * job or an earlier one is named by its id. When the server has no such
   * document the identifier is used as given, and the server decides; any
   * other failure to read it throws, so nothing is signed for a slug.
   */
  private async batchWriteTarget(
    job: ExecutionJobPlan,
    earlier: readonly ExecutionJobPlan[],
    signer: ISigner | undefined,
    signal?: AbortSignal,
  ): Promise<string> {
    const creates = (plan: ExecutionJobPlan) =>
      plan.documentId === job.documentId &&
      plan.actions.some((action) => action.type === "CREATE_DOCUMENT");
    if (
      !signer ||
      job.actions.every(isActionSigned) ||
      creates(job) ||
      earlier.some(creates)
    ) {
      return job.documentId;
    }
    const result = await this.sdk.GetDocument(
      {
        idOrSlug: job.documentId,
        view: viewFilterInputFromViewFilter({ branch: job.branch }),
      },
      undefined,
      signal,
    );
    return result.document?.document.id ?? job.documentId;
  }

  /**
   * Signs one batch job's actions for the job's own log.
   *
   * Each action is signed on its own for `(documentId, branch)`, the same
   * per-action signing the reactor's `signActions` does: no state prediction
   * across the job, so a job carrying a `CREATE_DOCUMENT` the push-prediction
   * path rejects still signs. An action already signed under a key is left
   * as it is: the reference `DriveClient` signs its jobs before handing them
   * here. With no signer the actions pass through unsigned, matching
   * {@link execute}.
   */
  private async signBatchJobActions(
    job: ExecutionJobPlan,
    signer: ISigner | undefined,
    signal?: AbortSignal,
  ): Promise<Action[]> {
    if (!signer) {
      return job.actions;
    }
    return Promise.all(
      job.actions.map((action) =>
        isActionSigned(action)
          ? Promise.resolve(action)
          : signStampedAction(
              action,
              signer,
              actionSigningTarget(action, job.documentId, job.branch),
              signal,
            ),
      ),
    );
  }

  /**
   * Deletes a document and announces it as a `Deleted` event.
   *
   * With a signer the delete is this client's own: it signs the document's
   * DELETE_DOCUMENT and sends it as `signedDelete`, and the Switchboard
   * completes it as its own work (the relationships into the document, its
   * drive's node and, with CASCADE, the orphaned descendants). A Switchboard
   * from before `signedDelete` cannot delete as the signer, so nothing is
   * sent ({@link GraphQLOperationNotSupportedError}). Without a signer the
   * Switchboard is asked to build the delete, which one that signs no writes
   * for its callers refuses.
   *
   * Pass a document id. A slug the signed path resolves first, and announces
   * the id; otherwise `deleteDocument` returns a boolean - there is no
   * document left to read an id off - so the identifier is announced verbatim
   * on `context.childId`. A subscriber keyed by id, `DocumentCache` included,
   * therefore only reacts to a delete by id.
   */
  async deleteDocument(
    identifier: string,
    propagate?: PropagationMode,
    signal?: AbortSignal,
  ): Promise<void> {
    await this.deleteWithReceipt(identifier, propagate, signal);
  }

  private async deleteWithReceipt(
    identifier: string,
    propagate?: PropagationMode,
    signal?: AbortSignal,
  ): Promise<ConsistencyToken | undefined> {
    const signer = await this.resolveSigner();
    const head = signer ? await this.headOf(identifier, signal) : undefined;
    if (signer && !head) {
      throw new Error(
        `Cannot delete "${identifier}": the Switchboard serves no such document`,
      );
    }
    const documentId = head?.id ?? identifier;
    const headers = this.driveIdHeaders({
      method: "deleteDocument",
      documentId,
    });
    const variables = {
      idOrSlug: documentId,
      propagate: propagationModeInput(propagate),
    };
    const action = signer ? deleteDocumentAction(documentId) : undefined;
    const signedDelete =
      action && signer
        ? toTransportAction(
            await signStampedAction(
              action,
              signer,
              actionSigningTarget(action, documentId, "main"),
              signal,
            ),
          )
        : undefined;
    let token: ConsistencyToken | undefined;
    if (
      await this.supportsBarrier(signal, headers, "deleteDocumentWithBarrier")
    ) {
      const { deleteDocumentWithBarrier } =
        await this.sdk.DeleteDocumentWithBarrier(
          { ...variables, signedDelete },
          headers,
          signal,
        );
      token = tokenFromBarrier(deleteDocumentWithBarrier.indexBarrier);
    } else if (signedDelete) {
      try {
        await this.sdk.DeleteDocumentSigned(
          { ...variables, signedDelete },
          headers,
          signal,
        );
      } catch (error) {
        if (!queriesUnknownArgument(error, "signedDelete")) throw error;
        throw new GraphQLOperationNotSupportedError(
          "deleteDocument",
          "the Switchboard predates signed deletes, so it cannot delete as the signer",
        );
      }
    } else {
      await this.sdk.DeleteDocument(variables, headers, signal);
    }

    this.emitChange({
      type: DOCUMENT_CHANGE_TYPE.Deleted,
      documents: [],
      context: { childId: documentId },
    });
    return token;
  }

  /**
   * Registers a change subscriber and returns its unsubscribe function.
   *
   * Two things produce the events delivered here. Every successful `create`,
   * `execute` and `deleteDocument` emits one, which is what makes a
   * `DocumentCache` built on this client invalidate after a dispatch. And,
   * unless realtime is switched off, the first call to this method opens a
   * websocket to the Switchboard and every change it reports - from another
   * user, another tab or a server-side processor - is emitted too. A write of
   * this client's own is therefore announced twice, once locally and once by
   * the server; the cache refetches twice, which is harmless.
   *
   * A websocket that cannot be opened or is refused is logged once and then
   * ignored: realtime is an enhancement, never a dependency. The failed socket
   * is closed, so the next subscriber to arrive tries again.
   *
   * `view` is accepted for interface compatibility and ignored: the emitted
   * documents are whatever the write returned, so there is nothing to re-scope.
   *
   * Events live in id space: `search.ids` is matched against the resolved
   * document id, never against the identifier the write was issued with. The
   * one exception is `deleteDocument`, which has no document to resolve an id
   * from - see its own note. A `DocumentCache` on this client must therefore
   * be read by id: a slug-keyed entry is never invalidated.
   */
  subscribe(
    search: SearchFilter,
    callback: (event: DocumentChangeEvent) => void,
    view?: ViewFilter,
  ): () => void {
    const listener: ChangeListener = { search, callback };
    this.listeners.push(listener);
    this.startRealtime();

    return () => {
      const index = this.listeners.indexOf(listener);
      if (index !== -1) {
        this.listeners.splice(index, 1);
      }
    };
  }

  /**
   * Closes the realtime socket, if one was opened.
   *
   * Registered subscribers are left in place: they still receive the events
   * this client produces itself.
   *
   * Disposing is NOT final - a later `subscribe` opens a new socket. React
   * remounts a tree by running an effect's cleanup and then the effect again,
   * on the same client, and `StrictMode` does exactly that on every mount; a
   * terminal flag here would leave those pages without realtime for good, with
   * nothing logged.
   */
  dispose(): void {
    for (const abort of this.indexSubscriptions) abort();
    this.teardownRealtime();
    this.jobSocket?.dispose();
    this.jobSocket = undefined;
  }

  /**
   * Binds a project's generated SDK to this client's transport and auth.
   *
   * Subgraphs are served next to the reactor's own supergraph, so the endpoint
   * is derived from the client's `url` by appending the name, and the SDK is
   * handed the same auth middleware every reactor call goes through. An app
   * therefore configures one URL and one token provider, and reaches every
   * capability of its Switchboard through this one client.
   *
   * `getSdk` is the function a GraphQL code generator emits for the subgraph's
   * schema - see the README in this folder for the codegen recipe.
   *
   * Transport and typing only. Subgraph results are not cached, produce no
   * change events and never reach `useDocument`.
   */
  subgraph<TSdk>(name: string, getSdk: SubgraphSdkFactory<TSdk>): TSdk {
    return this.subgraphs.get(name, getSdk);
  }

  /**
   * Runs a one-off GraphQL document against the Switchboard's own endpoint,
   * through the same transport and auth as everything else.
   *
   * The escape hatch for an operation not worth generating an SDK for. Pass a
   * document a code generator typed and the result type follows; pass a plain
   * `gql` document or a string and name the result type at the call site.
   */
  async request<TResult = unknown, TVariables extends Variables = Variables>(
    document: TypedGraphQLDocument<TResult, TVariables> | string,
    variables?: TVariables,
    options?: GraphQLRequestOptions,
  ): Promise<TResult> {
    const described = describeGraphQLDocument(document);
    return this.sdk.RunDocument<TResult>({
      operationName: options?.operationName ?? described.operationName,
      operationType: options?.operationType ?? described.operationType,
      document,
      variables,
      signal: options?.signal,
    });
  }

  /**
   * Shapes a document result page into the reactor's {@link PagedResults}.
   *
   * The items carry the same `PHDocumentFields` fragment as `get`, so the same
   * adapter rebuilds each one. `hasNextPage` gates the cursor exactly as
   * `getOperations` does: no cursor means no `next`.
   */
  private toDocumentResults<TDocument extends PHDocument = PHDocument>(
    page: {
      items: ReadonlyArray<PhDocumentFieldsFragment>;
      hasNextPage: boolean;
      cursor?: string | null;
    },
    effectivePaging: PagingOptions,
    branch: string | undefined,
    next: (cursor: string, limit: number) => Promise<PagedResults<TDocument>>,
  ): PagedResults<TDocument> {
    const nextCursor = page.hasNextPage
      ? (page.cursor ?? undefined)
      : undefined;
    return {
      results: page.items.map((item) =>
        phDocumentFromGetDocument<TDocument>(item, branch),
      ),
      options: effectivePaging,
      nextCursor,
      next: nextCursor
        ? () => next(nextCursor, effectivePaging.limit)
        : undefined,
    };
  }

  /**
   * Shapes a relationship-edge result page into the reactor's
   * {@link PagedResults}, restoring each edge's `Date` fields.
   */
  private toRelationshipResults(
    page: {
      items: ReadonlyArray<DocumentRelationshipFieldsFragment>;
      hasNextPage: boolean;
      cursor?: string | null;
    },
    effectivePaging: PagingOptions,
    next: (
      cursor: string,
      limit: number,
    ) => Promise<PagedResults<DocumentRelationship>>,
  ): PagedResults<DocumentRelationship> {
    const nextCursor = page.hasNextPage
      ? (page.cursor ?? undefined)
      : undefined;
    return {
      results: page.items.map((edge) => documentRelationshipFromEdge(edge)),
      options: effectivePaging,
      nextCursor,
      next: nextCursor
        ? () => next(nextCursor, effectivePaging.limit)
        : undefined,
    };
  }

  /**
   * The write half's `execute`: signs as the facade's `execute` does, submits
   * through `executeAsync` and returns once the job is accepted. When anyone
   * subscribes, the document is read back once the job is readable and
   * announced as `Updated`, as the facade's `execute` announces it; the handle
   * shares that read with its own `document()`.
   */
  private async submitExecute(
    documentIdentifier: string,
    branch: string,
    actions: Action[],
    signal?: AbortSignal,
  ): Promise<GraphQLJobWriteHandle> {
    const document = await this.get(documentIdentifier, { branch }, signal);
    return this.submitOnDocument(
      documentIdentifier,
      document,
      branch,
      actions,
      signal,
    );
  }

  /**
   * The write half's relationship writes: the source is read for the id the
   * action names and is signed for, and the target is resolved by
   * {@link relationshipTargetId}, as the in-process write client resolves
   * both before it signs.
   */
  private async submitRelationship(
    sourceIdentifier: string,
    targetIdentifier: string,
    branch: string,
    build: (sourceId: string, targetId: string) => Action,
    signal?: AbortSignal,
  ): Promise<GraphQLJobWriteHandle> {
    const source = await this.get(sourceIdentifier, { branch }, signal);
    const targetId = await this.relationshipTargetId(
      targetIdentifier,
      branch,
      signal,
    );
    return this.submitOnDocument(
      source.header.id,
      source,
      branch,
      [build(source.header.id, targetId)],
      signal,
    );
  }

  /**
   * The id a relationship's target names: a slug becomes its document's id,
   * and an identifier the Switchboard answers NOT_FOUND for is taken as
   * given, so a document still in flight names itself, as on the in-process
   * write side. Only the `document` scope is read.
   */
  private async relationshipTargetId(
    identifier: string,
    branch: string,
    signal: AbortSignal | undefined,
  ): Promise<string> {
    let result: GetDocumentQuery;
    try {
      result = await this.sdk.GetDocument(
        { idOrSlug: identifier, view: { branch, scopes: ["document"] } },
        undefined,
        signal,
      );
    } catch (error) {
      if (answersNotFound(error)) {
        return identifier;
      }
      throw error;
    }
    return result.document?.document.id ?? identifier;
  }

  /** Signs `actions` against `document` and submits them through `executeAsync`. */
  private async submitOnDocument(
    documentIdentifier: string,
    document: PHDocument,
    branch: string,
    actions: Action[],
    signal?: AbortSignal,
  ): Promise<GraphQLJobWriteHandle> {
    const preparedActions = await prepareActionsForPush(
      actions,
      document,
      this.documentModels(),
      await this.resolveSigner(),
      signal,
    );
    const headers = this.driveIdHeaders(
      { method: "execute", documentId: documentIdentifier },
      isDrive(document) ? document.header.id : undefined,
    );
    const variables = {
      documentIdOrSlug: documentIdentifier,
      actions: preparedActions.map(toTransportAction),
      branch,
    };
    const result = (await this.supportsBarrier(signal, headers))
      ? await this.sdk.MutateDocumentAsyncWithBarrier(
          variables,
          headers,
          signal,
        )
      : await this.sdk.MutateDocumentAsync(variables, headers, signal);
    const job = jobInfoFromGql(result.mutateDocumentAsync);
    const handle = new GraphQLJobWriteHandle(
      job,
      document.header.id,
      branch,
      (jobId, stage, stageSignal) =>
        this.waitForStage(jobId, stage, stageSignal),
      this.handleReader(document.header.id),
      signal,
    );
    if (this.listeners.length > 0) {
      void this.announceWrite(handle);
    }
    return handle;
  }

  /** The write half's `create`: the synchronous mutation, a settled handle. */
  private async submitCreate(
    document: PHDocument,
    parentIdentifier?: string,
    signal?: AbortSignal,
  ): Promise<WriteHandle> {
    const created = await this.createWithReceipt(
      document,
      parentIdentifier,
      signal,
    );
    return new GraphQLSettledWriteHandle(
      created.document.header.id,
      created.document.header.branch || "main",
      this.handleReader(created.document.header.id),
      created.token,
    );
  }

  /** The write half's `deleteDocument`: the synchronous mutation, a settled handle. */
  private async submitDeleteDocument(
    identifier: string,
    propagate?: PropagationMode,
    signal?: AbortSignal,
  ): Promise<WriteHandle> {
    const token = await this.deleteWithReceipt(identifier, propagate, signal);
    return new GraphQLSettledWriteHandle(
      identifier,
      "main",
      this.handleReader(identifier),
      token,
    );
  }

  /** Reads a write's document back, bounded by its receipt's token. */
  private handleReader(documentId: string): GraphQLHandleReader {
    return <TDocument extends PHDocument>(
      receipt: WriteReceipt,
      view: ViewFilter | undefined,
      signal: AbortSignal | undefined,
    ) =>
      this.get<TDocument>(
        documentId,
        { ...view, branch: receipt.branch },
        signal,
        receipt.token,
      );
  }

  /** Announces a write's document as `Updated` once it is readable. */
  private async announceWrite(handle: GraphQLJobWriteHandle): Promise<void> {
    let document: PHDocument;
    try {
      document = await handle.document();
    } catch (error) {
      logger.warn(
        "GraphQLReactorClient: could not read @documentId back to announce a write: @error",
        handle.documentId,
        error,
      );
      return;
    }
    this.emitChange({
      type: DOCUMENT_CHANGE_TYPE.Updated,
      documents: [document],
    });
  }

  /**
   * Waits for a job to settle a stage, resolving with a FAILED job too. Polls
   * `jobStatus` with a doubling interval; with realtime on, a `jobChanges`
   * event for the job wakes the wait early and the interval is only a safety
   * net. A failed subscription is logged once and the wait keeps polling.
   */
  private async waitForStage(
    jobId: string,
    stage: GraphQLJobStage,
    signal: AbortSignal | undefined,
  ): Promise<JobInfo> {
    const wakers = new Set<() => void>();
    const stopWatching = this.watchJob(jobId, () => {
      for (const wake of [...wakers]) wake();
    });
    try {
      let interval = STAGE_POLL_START_MS;
      for (;;) {
        const job = await this.getJobStatus(jobId, signal);
        if (settlesGraphQLJobStage(job.status, stage)) {
          return job;
        }
        await sleepUntilWoken(interval, wakers, signal);
        const max =
          stopWatching && !this.jobRealtimeBroken
            ? STAGE_POLL_REALTIME_MAX_MS
            : JOB_POLL_INTERVAL_MS;
        interval = Math.min(interval * 2, max);
      }
    } finally {
      stopWatching?.();
    }
  }

  /**
   * Subscribes to one job's `jobChanges` when realtime is on and the
   * subscription has not failed before. Returns the stop function, or
   * undefined when nothing was subscribed.
   */
  private watchJob(
    jobId: string,
    onChange: () => void,
  ): (() => void) | undefined {
    if (!this.subscriptionsUrl || this.jobRealtimeBroken) {
      return undefined;
    }
    this.jobSocket ??= createJobChangesSocket({
      wsUrl: this.subscriptionsUrl,
      ...makeAuthConnection(this.tokenProvider, this.subscriptionsUrl),
    });
    return this.jobSocket.watch(
      jobId,
      () => onChange(),
      (error) => {
        if (this.jobRealtimeBroken) {
          return;
        }
        this.jobRealtimeBroken = true;
        logger.warn(
          "GraphQLReactorClient: realtime job changes are unavailable, write handles fall back to polling jobStatus",
          error,
        );
      },
    );
  }

  /**
   * The `document` query with the `consistency` argument, or without it once
   * the Switchboard has refused the argument.
   */
  private async getDocumentAtConsistency(
    identifier: string,
    view: ViewFilterInput | undefined,
    token: ConsistencyToken,
    signal: AbortSignal | undefined,
  ): Promise<GetDocumentAtConsistencyResult> {
    if (!this.consistencyUnsupported) {
      const variables: GetDocumentAtConsistencyVariables = {
        idOrSlug: identifier,
        view,
        consistency: consistencyInputFromToken(token),
      };
      try {
        return await this.sdk.RunDocument<GetDocumentAtConsistencyResult>({
          operationName: "GetDocumentAtConsistency",
          operationType: "query",
          document: GetDocumentAtConsistencyDocument,
          variables,
          signal,
        });
      } catch (error) {
        if (!refusesConsistencyArgument(error)) {
          throw error;
        }
        this.consistencyUnsupported = true;
      }
    }
    return this.sdk.GetDocument(
      { idOrSlug: identifier, view },
      undefined,
      signal,
    );
  }

  /**
   * Opens the realtime socket on the first subscriber.
   *
   * The subscription is a firehose - no `search` argument - and this client
   * applies each subscriber's own filter on the way out, exactly as it does for
   * its own emissions.
   */
  private startRealtime(): void {
    if (!this.subscriptionsUrl || this.realtimeStarted) {
      return;
    }

    this.realtimeStarted = true;
    const generation = this.realtimeGeneration;
    const stop = startDocumentChangesSubscription({
      wsUrl: this.subscriptionsUrl,
      ...makeAuthConnection(this.tokenProvider, this.subscriptionsUrl),
      onEvent: (event) => this.emitServerEvent(event),
      onError: (error) => this.handleRealtimeFailure(generation, error),
    });

    if (this.realtimeGeneration !== generation) {
      // The socket failed while it was being opened, so the failure was handled
      // before this stop function existed. Close what it holds.
      stop();
      return;
    }
    this.stopRealtime = stop;
  }

  /**
   * Gives up on a failed socket so that a later subscriber can try again.
   *
   * `graphql-ws` retries on its own and only reports here once it has given up,
   * or once the Switchboard refused the credentials the socket carried - which
   * `shouldRetry` declines to retry at all. Keeping the dead stop function
   * would make every later `subscribe` a no-op, so realtime would stay off for
   * the life of the page even after the user signs in.
   *
   * Why it died is recorded: a refusal is undone by a credential change and
   * nothing else, and {@link notifyCredentialsChanged} acts only on that.
   *
   * The generation stamp discards a report from a socket that has already been
   * replaced or disposed.
   */
  private handleRealtimeFailure(generation: number, error: unknown): void {
    if (generation !== this.realtimeGeneration) {
      return;
    }
    this.teardownRealtime();
    this.realtimeRefusedCredentials = isAuthRefusalClose(error);
    this.logRealtimeError(error);
  }

  /**
   * Reopens realtime after a sign-in, a sign-out or a token swap.
   *
   * Call it whenever the credentials this client authenticates with change.
   *
   * A live socket is replaced. `connectionParams` are resolved once, when the
   * socket opens, so a socket keeps presenting the credentials it was opened
   * with until something closes it - and a sign-out closes nothing. That left
   * a signed-out tab still receiving the previous identity's document changes,
   * on a shared machine, for as long as the socket happened to survive.
   *
   * A refused socket is reopened, for the same reason from the other side:
   * otherwise it stays closed until an unrelated component happens to
   * `subscribe`, so signing in leaves realtime off with nothing said - the
   * state `handleRealtimeFailure` resets to avoid.
   *
   * A socket that died for any other reason is left alone: a network failure
   * is not something a new token fixes, and reopening one here would turn a
   * credential change into a reconnect loop.
   */
  notifyCredentialsChanged(): void {
    if (!this.realtimeStarted && !this.realtimeRefusedCredentials) {
      return;
    }
    // Drops the old socket, and with it the old credentials, before any new
    // one opens. `teardownRealtime` clears the refusal flag too.
    this.teardownRealtime();
    if (this.listeners.length === 0) {
      // Nobody to deliver to. The next `subscribe` opens a socket anyway.
      return;
    }
    this.startRealtime();
  }

  /** Closes the socket and lets a later subscriber open a new one. */
  private teardownRealtime(): void {
    this.realtimeGeneration += 1;
    this.realtimeStarted = false;
    this.realtimeRefusedCredentials = false;
    this.stopRealtime?.();
    this.stopRealtime = undefined;
  }

  /** Maps a server event onto the client-side event and emits it. */
  private emitServerEvent(event: DocumentChangesEventPayload): void {
    this.emitChange({
      type: documentChangeTypes[event.type],
      // The subscription carries no branch, so the documents are read as being
      // on the server's default branch - which is the only branch the
      // Switchboard pushes changes for today.
      documents: event.documents.map((document) =>
        phDocumentFromGetDocument(document),
      ),
      context: event.context
        ? {
            parentId: event.context.parentId ?? undefined,
            childId: event.context.childId ?? undefined,
          }
        : undefined,
    });
  }

  /**
   * Reports a broken realtime socket once per client, however many sockets it
   * goes through.
   *
   * `graphql-ws` retries on its own, and a Switchboard without a websocket
   * endpoint would otherwise fill the console for as long as the page is open.
   */
  private logRealtimeError(error: unknown): void {
    if (this.realtimeErrorLogged) {
      return;
    }
    this.realtimeErrorLogged = true;
    logger.warn(
      "GraphQLReactorClient: realtime document changes are unavailable, falling back to local change events",
      error,
    );
  }

  /**
   * Delivers an event to every matching subscriber.
   *
   * A subscriber that throws is logged and skipped so one bad listener cannot
   * stop the others from being notified.
   */
  private emitChange(event: DocumentChangeEvent): void {
    for (const listener of [...this.listeners]) {
      if (!eventMatchesSearch(event, listener.search)) {
        continue;
      }

      try {
        listener.callback(event);
      } catch (error) {
        logger.error(
          "GraphQLReactorClient: a document change subscriber threw",
          error,
        );
      }
    }
  }
}

/**
 * The read half of {@link GraphQLReactorClient}: every read is the client's
 * own, and nothing that writes is reachable from it.
 */
class GraphQLReadHalf implements IReactorBrowserReadClient {
  readonly drives: IDriveReadClient;

  constructor(
    private readonly client: GraphQLReactorClient,
    nodes: IDriveNodeSource,
  ) {
    this.drives = new GraphQLDriveReadClient(nodes);
  }

  get<TDocument extends PHDocument>(
    identifier: string,
    view?: ViewFilter,
    signal?: AbortSignal,
    consistencyToken?: ConsistencyToken,
  ): Promise<TDocument> {
    return this.client.get<TDocument>(
      identifier,
      view,
      signal,
      consistencyToken,
    );
  }

  getMany<TDocument extends PHDocument>(
    documentIds: string[],
    view?: ViewFilter,
    signal?: AbortSignal,
    consistencyToken?: ConsistencyToken,
  ): Promise<TDocument[]> {
    return this.client.getMany<TDocument>(
      documentIds,
      view,
      signal,
      consistencyToken,
    );
  }

  find(
    search: SearchFilter,
    view?: ViewFilter,
    paging?: PagingOptions,
    signal?: AbortSignal,
  ): Promise<PagedResults<PHDocument>> {
    return this.client.find(search, view, paging, signal);
  }

  getOperations(
    documentIdentifier: string,
    view?: ViewFilter,
    filter?: OperationFilter,
    paging?: PagingOptions,
    signal?: AbortSignal,
  ): Promise<PagedResults<Operation>> {
    return this.client.getOperations(
      documentIdentifier,
      view,
      filter,
      paging,
      signal,
    );
  }

  subscribe(
    search: SearchFilter,
    callback: (event: DocumentChangeEvent) => void,
    view?: ViewFilter,
  ): () => void {
    return this.client.subscribe(search, callback, view);
  }

  waitForJob(jobId: string | JobInfo, signal?: AbortSignal): Promise<JobInfo> {
    return this.client.waitForJob(jobId, signal);
  }

  getJobStatus(jobId: string, signal?: AbortSignal): Promise<JobInfo> {
    return this.client.getJobStatus(jobId, signal);
  }
}

/**
 * Sleeps for `ms`, or less when a waker in `wakers` fires first. Each sleep
 * adds its own waker and removes it when it ends.
 */
function sleepUntilWoken(
  ms: number,
  wakers: Set<() => void>,
  signal: AbortSignal | undefined,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortReason(signal));
      return;
    }
    const finish = () => {
      clearTimeout(timer);
      wakers.delete(finish);
      signal?.removeEventListener("abort", onAbort);
    };
    const wake = () => {
      finish();
      resolve();
    };
    const onAbort = () => {
      finish();
      if (signal) reject(abortReason(signal));
    };
    const timer = setTimeout(wake, ms);
    wakers.add(wake);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Whether a request failed because the Switchboard's `document` query has no
 * `consistency` argument, or its schema no `ConsistencyTokenInput`.
 */
/** The most ids one `getMany` request reads. */
const GET_MANY_CHUNK_SIZE = 50;

const PH_DOCUMENT_FIELDS_SOURCE = print(PhDocumentFieldsFragmentDoc);

function consistencyInputFromToken(
  token: ConsistencyToken,
): GetDocumentAtConsistencyVariables["consistency"] {
  return {
    version: token.version,
    createdAtUtcIso: token.createdAtUtcIso,
    coordinates: token.coordinates.map((coordinate) => ({
      documentId: coordinate.documentId,
      scope: coordinate.scope,
      branch: coordinate.branch,
      operationIndex: coordinate.operationIndex,
    })),
  };
}

function refusesConsistencyArgument(error: unknown): boolean {
  const errors = (error as { response?: { errors?: unknown } } | null)?.response
    ?.errors;
  if (!Array.isArray(errors)) {
    return false;
  }
  return errors.some((entry) => {
    const message = (entry as { message?: unknown } | null)?.message;
    return (
      typeof message === "string" &&
      (message.includes('"consistency"') ||
        message.includes('"ConsistencyTokenInput"'))
    );
  });
}

/** Whether the Switchboard refused a read because the document does not exist. */
function answersNotFound(error: unknown): boolean {
  const errors = (error as { response?: { errors?: unknown } } | null)?.response
    ?.errors;
  if (!Array.isArray(errors)) {
    return false;
  }
  return errors.some(
    (entry) =>
      (entry as { extensions?: { code?: unknown } } | null)?.extensions
        ?.code === "NOT_FOUND",
  );
}

/** {@link GraphQLReactorClient.nodeSource}, as a function. */
export function createGraphQLDriveNodeSource(
  client: GraphQLReactorClient,
): IDriveNodeSource {
  return client.nodeSource();
}

/**
 * Whether a value is a {@link GraphQLReactorClient}, including one built by
 * another copy of this module.
 *
 * Use this rather than `instanceof`: the brand it tests for is shared by every
 * copy of the class, so a client built by a hot-replaced module or by a package
 * that bundled its own copy is still recognised.
 */
export function isGraphQLReactorClient(
  client: unknown,
): client is GraphQLReactorClient {
  return (
    (client as Partial<GraphQLReactorClient> | null | undefined)?.[
      graphQLReactorClientBrand
    ] === true
  );
}

/** The schema's change types, mapped onto the reactor's. */
const documentChangeTypes: Record<GqlDocumentChangeType, DocumentChangeType> = {
  [GqlDocumentChangeType.Created]: DOCUMENT_CHANGE_TYPE.Created,
  [GqlDocumentChangeType.Deleted]: DOCUMENT_CHANGE_TYPE.Deleted,
  [GqlDocumentChangeType.Updated]: DOCUMENT_CHANGE_TYPE.Updated,
  [GqlDocumentChangeType.ParentAdded]: DOCUMENT_CHANGE_TYPE.ParentAdded,
  [GqlDocumentChangeType.ParentRemoved]: DOCUMENT_CHANGE_TYPE.ParentRemoved,
  [GqlDocumentChangeType.ChildAdded]: DOCUMENT_CHANGE_TYPE.ChildAdded,
  [GqlDocumentChangeType.ChildRemoved]: DOCUMENT_CHANGE_TYPE.ChildRemoved,
};

/**
 * Decides whether an event reaches a subscriber.
 *
 * Every populated field of the search filter is an AND condition, matching the
 * reactor's own subscription manager - which also treats an empty array as a
 * filter that nothing satisfies. `parentId` is a drive concept and is ignored.
 *
 * A `Deleted` event carries no documents, so it is matched on its
 * `context.childId` for identifier filters and delivered unconditionally to
 * type and slug filters: there is no document left to check them against.
 */
function eventMatchesSearch(
  event: DocumentChangeEvent,
  search: SearchFilter,
): boolean {
  const deleted = event.type === DOCUMENT_CHANGE_TYPE.Deleted;
  const { ids, slugs, type } = search;

  if (ids) {
    const eventIds = deleted
      ? [event.context?.childId]
      : event.documents.map((document) => document.header.id);
    if (!eventIds.some((id) => id !== undefined && ids.includes(id))) {
      return false;
    }
  }

  if (slugs && !deleted) {
    const eventSlugs = event.documents.map((document) => document.header.slug);
    if (!eventSlugs.some((slug) => slugs.includes(slug))) {
      return false;
    }
  }

  if (type && !deleted) {
    const eventTypes = event.documents.map(
      (document) => document.header.documentType,
    );
    if (!eventTypes.includes(type)) {
      return false;
    }
  }

  return true;
}

/**
 * Maps a reactor `ViewFilter` onto the GraphQL `ViewFilterInput`.
 *
 * Point-in-time reads are rejected: the Switchboard read API has no revision
 * argument, so silently returning the head state would be wrong.
 */
export function viewFilterInputFromViewFilter(
  view?: ViewFilter,
): ViewFilterInput | undefined {
  if (!view) {
    return undefined;
  }

  if (viewIsPointInTime(view)) {
    throw new GraphQLOperationNotSupportedError(
      "view",
      "point-in-time views are not supported by GraphQLReactorClient",
    );
  }

  if (view.branch === undefined && view.scopes === undefined) {
    return undefined;
  }

  return { branch: view.branch, scopes: view.scopes };
}

function pagingInputFromPaging(
  paging?: PagingOptions,
): PagingInput | undefined {
  if (!paging) {
    return undefined;
  }
  return { cursor: paging.cursor, limit: paging.limit };
}

/**
 * Whether a search names `ids` or `slugs`, which the Switchboard `findDocuments`
 * query cannot honour (it filters by `type` and `parentId`).
 *
 * The test is PRESENCE, not length: the reactor `find` contract
 * (`packages/reactor/src/core/reactor.ts`) dispatches on `search.ids` /
 * `search.slugs` being present, so `find({ ids: [] })` is an identifier search
 * that must yield the empty set -- not a plain type query over every document.
 * The GraphQL surface cannot express an identifier search at all, so a present
 * (even empty) `ids`/`slugs` is refused rather than served as the wrong query.
 */
function searchNamesIdentifiers(search: SearchFilter): boolean {
  return search.ids !== undefined || search.slugs !== undefined;
}

/** Whether a view asks for a point-in-time read the GraphQL surface cannot express. */
function viewIsPointInTime(view?: ViewFilter): boolean {
  return view?.revision !== undefined;
}

/**
 * The single source of truth for whether the Switchboard `findDocuments` query
 * can serve a `find`. It is servable iff the search names neither `ids` nor
 * `slugs` (present, regardless of length) AND the view is not point-in-time:
 * each is a by-contract limitation of a surface that filters only by
 * `type`/`parentId` at head. Exported so a caller can route around an
 * unservable search instead of catching the error `find` throws for it.
 */
export function findIsServableOverGraphQL(
  search: SearchFilter,
  view?: ViewFilter,
): boolean {
  return !searchNamesIdentifiers(search) && !viewIsPointInTime(view);
}

/** Rebuilds a relationship edge from its GraphQL fields. */
function documentRelationshipFromEdge(
  edge: DocumentRelationshipFieldsFragment,
): DocumentRelationship {
  const relationship: DocumentRelationship = {
    sourceId: edge.sourceId,
    targetId: edge.targetId,
    relationshipType: edge.relationshipType,
    createdAt: dateFromDateTime(edge.createdAt),
    updatedAt: dateFromDateTime(edge.updatedAt),
  };
  const metadata = edge.metadata;
  if (isPlainObject(metadata)) {
    relationship.metadata = metadata;
  }
  return relationship;
}

/**
 * Restores a `Date` from the `DateTime` scalar, which deserializes as either an
 * ISO string or a `Date`, reusing the get-path's {@link isoStringFromDateTime}.
 *
 * A null, absent or unparseable value is a malformed timestamp from the server,
 * not something to coerce to the epoch or an `Invalid Date`: it throws, so the
 * malformed edge surfaces as a genuine failure rather than a silently-wrong
 * `DocumentRelationship`.
 */
function dateFromDateTime(value: string | Date | null | undefined): Date {
  if (value === null || value === undefined) {
    throw new Error(
      "relationship edge is missing a required DateTime timestamp",
    );
  }
  const date = new Date(isoStringFromDateTime(value));
  if (Number.isNaN(date.getTime())) {
    throw new Error(
      `relationship edge carries an unparseable DateTime timestamp: ${String(value)}`,
    );
  }
  return date;
}

/**
 * Whether a JSON value is a plain object, so relationship `metadata` is assigned
 * only when it is one. A non-object JSON scalar (string, number, array, null)
 * is dropped exactly as a null is, rather than cast to `Record` and trusted.
 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The reactor and the GraphQL schema disagree on the enum: the reactor's
 * `None` is the schema's `ORPHAN`. This is the inverse of the server's
 * `toReactorPropagationMode`.
 */
const propagationModeInputs: Record<PropagationMode, GqlPropagationMode> = {
  cascade: GqlPropagationMode.Cascade,
  none: GqlPropagationMode.Orphan,
};

function propagationModeInput(
  propagate?: PropagationMode,
): GqlPropagationMode | undefined {
  return propagate === undefined ? undefined : propagationModeInputs[propagate];
}

/**
 * Stamps and signs the actions about to be pushed.
 *
 * With no signer the actions go out exactly as given, batch or not - this
 * client does not require signatures. With one, every action is signed:
 * {@link prepareSignedActions} predicts the chain a batch will produce by
 * running the document's own reducer between signatures, which is why a batch
 * needs the module matching the document's type and exact version.
 *
 * A batch that cannot be predicted - no matching module, mixed scopes, an
 * action needing history - throws here, before the mutation. Sending it
 * unsigned instead would silently drop the signatures the caller asked for.
 */
async function prepareActionsForPush(
  actions: Action[],
  document: PHDocument,
  documentModels: readonly DocumentModelModule<any>[],
  signer: ISigner | undefined,
  signal?: AbortSignal,
): Promise<Action[]> {
  if (!signer || actions.length === 0) {
    return actions;
  }

  // Only a batch needs the reducer, and it needs the EXACT one the document was
  // written with - the same rule the server applies in `SimpleJobExecutor`.
  const module =
    actions.length > 1
      ? resolveDocumentModelModule(
          documentModels,
          document.header.documentType,
          documentModelVersion(document),
        )
      : undefined;

  return prepareSignedActions(actions, document, signer, module, signal);
}

/**
 * The document-model version the document's actions must be reduced with.
 *
 * `state` arrives as JSON over GraphQL, so its `document` scope is only as
 * reliable as the server that sent it - one written before that scope existed
 * carries no version at all. `normalizeDocumentModelVersion` maps that, and 0,
 * to 1: the same rule `SimpleJobExecutor` applies before asking the registry
 * for a module, so client and server cannot resolve different reducers.
 */
function documentModelVersion(document: PHDocument): number {
  const documentScope = document.state.document as PHDocumentState | undefined;
  return normalizeDocumentModelVersion(documentScope?.version);
}

/**
 * Rebuilds a reactor {@link JobInfo} from what the server reported. An unknown
 * job arrives as the reactor's own: FAILED with an empty `documentId`.
 */
function jobInfoFromGql(job: JobInfoWithBarrierFragment): JobInfo {
  const token = job.consistencyToken;
  if (token.version !== 1) {
    throw new Error(
      `Job ${job.id} carries consistency token version ${token.version}, which this client cannot read`,
    );
  }
  if (
    token.indexBarrier != null &&
    (typeof token.indexBarrier !== "string" || !token.indexBarrier.trim())
  ) {
    throw new Error("Invalid index write proof");
  }
  const info: JobInfo = {
    id: job.id,
    documentId: job.documentId,
    status: job.status as JobStatus,
    createdAtUtcIso: isoStringFromDateTime(job.createdAt),
    consistencyToken: {
      version: 1,
      createdAtUtcIso: token.createdAtUtcIso,
      ...(token.indexBarrier != null && { indexBarrier: token.indexBarrier }),
      coordinates: token.coordinates.map((coordinate) => ({ ...coordinate })),
    },
    meta: {
      batchId: job.meta.batchId,
      batchJobIds: [...job.meta.batchJobIds],
    },
  };
  if (job.completedAt != null) {
    info.completedAtUtcIso = isoStringFromDateTime(job.completedAt);
  }
  if (job.result != null) {
    info.result = job.result as JobResultSummary;
  }
  if (job.error != null) {
    // The server keeps stacks to itself; a message always comes with its name.
    info.error = {
      name: job.errorName ?? "Error",
      message: job.error,
      stack: "",
    };
  }
  return info;
}

/**
 * The header a Switchboard's drive middleware and load balancer key on. A
 * request carries it only when it is known to belong to that one drive: the
 * server answers any drive it does not own with 421.
 */
const DRIVE_ID_HEADER = "Drive-Id";

type Created<D extends PHDocument> = { document: D; token?: ConsistencyToken };

function combinedPositions(
  tokens: readonly ConsistencyToken[],
): ConsistencyToken {
  const positions = new Map<string, ConsistencyToken["coordinates"][number]>();
  let createdAtUtcIso = "";
  for (const token of tokens) {
    if (token.createdAtUtcIso > createdAtUtcIso)
      createdAtUtcIso = token.createdAtUtcIso;
    for (const coordinate of token.coordinates) {
      const key = JSON.stringify([
        coordinate.documentId,
        coordinate.scope,
        coordinate.branch,
      ]);
      const held = positions.get(key);
      if (!held || coordinate.operationIndex > held.operationIndex)
        positions.set(key, coordinate);
    }
  }
  return {
    version: 1,
    createdAtUtcIso: createdAtUtcIso || new Date().toISOString(),
    coordinates: [...positions.values()],
  };
}

function creationToken(jobs: Record<string, JobInfo>): ConsistencyToken {
  if (!Object.hasOwn(jobs, "create"))
    throw new IndexQueryError("INDEX_UNAVAILABLE", true);
  return jobs.create.consistencyToken;
}

function tokenFromBarrier(
  indexBarrier: string | null | undefined,
): ConsistencyToken | undefined {
  if (indexBarrier === null) return;
  if (typeof indexBarrier !== "string" || !indexBarrier.trim())
    throw new IndexQueryError("INDEX_UNAVAILABLE", true);
  return {
    version: 1,
    createdAtUtcIso: new Date().toISOString(),
    coordinates: [],
    indexBarrier,
  };
}

function driveIdHeaders(driveId: string): Record<string, string> | undefined {
  return driveId === "" ? undefined : { [DRIVE_ID_HEADER]: driveId };
}

function isDrive(document: PHDocument): boolean {
  return isDriveType(document.header.documentType);
}

function isDriveType(documentType: string): boolean {
  return (DRIVE_DOCUMENT_TYPES as readonly string[]).includes(documentType);
}

/**
 * Surfaces a 421 from the Switchboard's drive middleware, which graphql-request
 * reports as a `ClientError`, as {@link GraphQLWrongBackendError}.
 */
function withWrongBackendErrors(
  middleware: SdkFunctionWrapper,
): SdkFunctionWrapper {
  return async (action, ...rest) => {
    try {
      return await middleware(
        async (headers) => {
          try {
            return await action(headers);
          } catch (error) {
            throw indexResponseError(error, rest[1] === "mutation") ?? error;
          }
        },
        ...rest,
      );
    } catch (error) {
      throw wrongBackendErrorOf(error) ?? error;
    }
  };
}

function wrongBackendErrorOf(
  error: unknown,
): GraphQLWrongBackendError | undefined {
  const response = (
    error as {
      response?: { status?: unknown; body?: unknown; [key: string]: unknown };
    } | null
  )?.response;
  if (response?.status !== 421) {
    return undefined;
  }
  let payload: unknown = response.body;
  if (typeof payload === "string") {
    try {
      payload = JSON.parse(payload);
    } catch {
      // Not JSON: kept as the text the server sent.
    }
  }
  const driveId = (payload as { driveId?: unknown } | null)?.driveId;
  return new GraphQLWrongBackendError(
    typeof driveId === "string" ? driveId : "",
    payload,
    { cause: error },
  );
}

function isSettled(job: JobInfo): boolean {
  const status: string = job.status;
  return status === "READ_READY" || status === "FAILED";
}

function abortReason(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  return reason instanceof Error ? reason : new Error(String(reason));
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortReason(signal));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      if (signal) reject(abortReason(signal));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** As the reactor's `signAction` reads it: the last tuple names a key. */
function isActionSigned(action: Action): boolean {
  const signer = action.context?.signer;
  return Boolean(signer?.app?.key && signer.signatures.at(-1)?.[1]);
}

/**
 * The logged-in Renown user's signer, read per call; none when nobody is.
 * Nobody logged in, the signer is asked to sign someone in first (hosted
 * Connect's browser pseudonym).
 */
export async function ambientRenownSigner(): Promise<ISigner | undefined> {
  if (typeof window === "undefined") {
    return undefined;
  }
  const renown = getPHStore()?.renown;
  if (!renown) return undefined;
  const signer = renown.signer as ISigner & {
    ensureUser?: () => Promise<void>;
  };
  if (!renown.user && signer.ensureUser) {
    await signer.ensureUser().catch(() => undefined);
  }
  return renown.user ? renown.signer : undefined;
}

/**
 * The revision the pushed operations start from: the lowest head revision
 * across the scopes the actions target.
 *
 * The baseline is only meaningful together with {@link scopesForActions}: a
 * batch that touches a scope at revision 1 and one at revision 5000 would
 * otherwise re-download the whole history of every scope of the document.
 */
function sinceRevisionForActions(
  document: PHDocument,
  actions: Action[],
): number {
  const revisions = actions.map(
    (action) => document.header.revision[action.scope] ?? 0,
  );
  return revisions.length > 0 ? Math.min(...revisions) : 0;
}

/** The distinct scopes the pushed actions target, in first-seen order. */
function scopesForActions(actions: Action[]): string[] | undefined {
  if (actions.length === 0) {
    return undefined;
  }
  return [...new Set(actions.map((action) => action.scope))];
}
