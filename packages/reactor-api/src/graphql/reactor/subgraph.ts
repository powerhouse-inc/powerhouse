import { constantCase } from "change-case";
import {
  ActionScopeMismatchError,
  childLogger,
  ConsoleLogger,
  isReservedOperationName,
  moduleSpecification,
  type Action,
  type DocumentModelModule,
} from "document-model";
import {
  DriveCollectionId,
  filterIndexBarrier,
  parseDriveUrl,
  type DeleteAuthorizer,
  type ConsistencyToken,
} from "@powerhousedao/reactor";
import { logAdministration } from "@powerhousedao/shared/processors";
import { GraphQLError } from "graphql";
import { optionalOneOf, requireOneOf } from "../argument-aliases.js";
import { ForbiddenError } from "../errors.js";
import { withFilter } from "graphql-subscriptions";
import { gql } from "graphql-tag";
import schemaSource from "./schema.graphql";
import {
  AuthorizedDocumentHandle,
  type CanonicalDocumentId,
} from "../../services/authorization.service.js";
import { INHERITING_RELATIONSHIP } from "../../services/get-parent-ids.js";
import { BaseSubgraph } from "../base-subgraph.js";
import { scopeOf } from "../indexes/context.js";
import { isNotFoundError } from "./resolvers.js";
import type { Context, RemoteSyncSource, SubgraphArgs } from "../types.js";
import {
  collectChangedDocumentIds,
  matchesJobFilter,
  matchesSearchFilter,
  toGqlDocumentChangeEvent,
} from "./adapters.js";
import { newEdge, writtenDocumentId } from "./action-targets.js";
import { isDriveContainerType } from "./constants.js";
import {
  combineIndexBarriers,
  indexQueries,
  resolveIndexUpdate,
  subscribeIndex,
} from "./index-transport.js";
import {
  driveNodeTypeName,
  getServedDescendants,
  getServedNode,
  listServedNodes,
  requireDriveNodeSource,
  type DriveNodeGate,
} from "./drive-nodes.js";
import type {
  ActionInput,
  MutationCreateDocumentArgs,
  MutationDeleteDocumentArgs,
  Resolvers,
  SyncEnvelopeInput,
} from "./gen/graphql.js";
import {
  DocumentChangeFeed,
  ensureJobSubscription,
  getPubSub,
  SUBSCRIPTION_TRIGGERS,
  type DocumentChangesPayload,
  type JobChangesPayload,
} from "./pubsub.js";
import * as resolvers from "./resolvers.js";
import { runAsCaller } from "../../services/host-session-scope.js";
import type { SyncSessionState } from "../../services/sync-session.js";

const administrationLogger = childLogger(["reactor-api", "administration"]);

/**
 * A subscription filter decided as its subscriber: it runs when an event is
 * published, outside the subscriber's request, so a host session's scope is
 * entered here.
 */
export function asSubscriber<P, A>(
  filter: (payload: P, args: A, ctx: Context | undefined) => Promise<boolean>,
): (payload: P, args: A, ctx: Context | undefined) => Promise<boolean> {
  return (payload, args, ctx) =>
    runAsCaller(ctx?.user, () => filter(payload, args, ctx));
}

/** The scope of each action type, in the document's own model version. */
function declaredScopes(module: DocumentModelModule): Map<string, string> {
  return new Map(
    moduleSpecification(module)?.modules.flatMap(({ operations }) =>
      operations.map(
        ({ name, scope }) => [constantCase(name ?? ""), scope] as const,
      ),
    ),
  );
}

export class ReactorSubgraph extends BaseSubgraph {
  /**
   * Marks this class as the core reactor subgraph, the one registered without
   * a package that is handed {@link SubgraphArgs.remoteSync}. The manager
   * checks that the class owns it, so a subclass, which inherits it, is not
   * handed the source.
   */
  static readonly coreRemoteSync = true;

  // temp
  private logger = new ConsoleLogger(["ReactorSubgraph"]);

  /**
   * A resolver's failure: a document that does not exist is an answer (a
   * client asking for one it just removed), logged at info; anything else
   * is an error.
   */
  private logFailure(message: string, ...replacements: unknown[]): void {
    const error = replacements[replacements.length - 1];
    if (isNotFoundError(error)) this.logger.info(message, ...replacements);
    else this.logger.error(message, ...replacements);
  }

  /** See {@link SubgraphArgs.remoteSync}. */
  readonly #remoteSync: RemoteSyncSource;

  constructor(args: SubgraphArgs) {
    super(args);
    this.#remoteSync = args.remoteSync ?? {};
    this.logger.verbose(`constructor()`);
  }

  override name = "r";
  hasSubscriptions = true;
  /** See {@link resolvers.WRITE_SIDE_QUERIES}. */
  readonly writeSideQueries: readonly string[] =
    resolvers.WRITE_CLIENT_QUERIES.map((field) => `Query.${field}`);

  #documentChanges: DocumentChangeFeed | undefined;

  private get documentChanges(): DocumentChangeFeed {
    this.#documentChanges ??= new DocumentChangeFeed(this.readClient);
    return this.#documentChanges;
  }

  /**
   * Checks a job's actions before it is submitted. Each action is decided
   * against the job's document, and a document-scope action also against the
   * document it writes, which its input names ({@link writtenDocumentId}, the
   * routing the reactor applies): a job on the caller's document could
   * otherwise carry a delete or a relationship write for another. A new edge
   * is also decided against its target ({@link assertCanLinkTo}), since grants
   * inherit through it. Then each action's scope is checked, unless the job's
   * batch also upgrades the document (`upgraded`): its operations may have
   * other scopes by then.
   * Returns the job document's handle.
   */
  private async assertCanApplyActions(
    documentIdOrSlug: string,
    actions: readonly unknown[],
    ctx: Context,
    branch?: string | null,
    upgraded: ReadonlySet<string> = new Set(),
  ): Promise<AuthorizedDocumentHandle> {
    let handle = AuthorizedDocumentHandle.skipped(documentIdOrSlug);
    for (const action of actions) {
      if (!action || typeof action !== "object") continue;
      const actionObj = action as { type?: unknown; input?: unknown };
      const operationType = actionObj.type;
      if (typeof operationType !== "string") continue;

      const writes = writtenDocumentId(
        operationType,
        actionObj.input,
        documentIdOrSlug,
      );
      handle = await this.assertCanExecuteOperation(
        documentIdOrSlug,
        operationType,
        ctx,
      );
      if (writes !== documentIdOrSlug) {
        await this.assertCanExecuteOperation(writes, operationType, ctx);
      }

      const edge = newEdge(operationType, actionObj.input);
      if (edge) {
        await this.assertCanLinkTo(edge.targetId, edge.relationshipType, ctx);
      }
    }
    await this.#assertDeclaredScopes(
      handle.fetchIdentifier,
      branch ?? undefined,
      actions,
      upgraded,
    );
    return handle;
  }

  /**
   * Refuses an action that names another scope than its operation, which the
   * reactor would store with an error. Base actions, record-only operations and
   * types the model doesn't declare pass. So does every action when the
   * document or its model can't be read, such as one still being created or a
   * model that loads on first use: the reactor decides those.
   */
  async #assertDeclaredScopes(
    identifier: string,
    branch: string | undefined,
    actions: readonly unknown[],
    upgraded: ReadonlySet<string>,
  ): Promise<void> {
    if (actions.length === 0) return;
    let module: DocumentModelModule;
    try {
      const document = await this.readClient.get(identifier, {
        branch: branch ?? "main",
        scopes: ["document"],
      });
      const { id, slug } = document.header;
      if (upgraded.has(id) || upgraded.has(slug)) return;
      module =
        await this.readClient.getDocumentModelModuleForDocument(document);
    } catch {
      return;
    }
    const scopes = declaredScopes(module);
    for (const action of actions) {
      const { type, scope } = (action ?? {}) as Partial<Action>;
      // The parser refuses these with its own message.
      if (typeof type !== "string" || typeof scope !== "string" || !scope) {
        continue;
      }
      if (isReservedOperationName(type)) continue;
      const declared = scopes.get(type);
      if (declared && declared !== "document" && declared !== scope) {
        throw new GraphQLError(
          new ActionScopeMismatchError(type, declared, scope).message,
          { extensions: { code: "BAD_USER_INPUT" } },
        );
      }
    }
  }

  /**
   * Whether the caller may make a document the target of a new edge. An
   * {@link INHERITING_RELATIONSHIP} edge passes the source's grants down to
   * the target, so it needs write on the target, as granting would; any other
   * type needs read, so nothing links what its caller cannot see. A type that
   * is not a string is decided as an inheriting edge.
   */
  private async assertCanLinkTo(
    targetIdOrSlug: string,
    relationshipType: unknown,
    ctx: Context,
  ): Promise<void> {
    if (
      typeof relationshipType === "string" &&
      relationshipType !== INHERITING_RELATIONSHIP
    ) {
      await this.assertCanRead(targetIdOrSlug, ctx);
      return;
    }
    await this.assertCanWrite(targetIdOrSlug, ctx);
  }

  /**
   * The read gate a drive node read passes, as the reactor-drive subgraph
   * applies it: the drive is listed to the caller (reactor read gate, then the
   * host's ACL); its nodes are then served as the legacy node list was.
   */
  #driveNodeGate(ctx: Context): DriveNodeGate {
    return {
      servesDrive: async (driveId) => {
        try {
          return await this.listsDocument(driveId, ctx);
        } catch {
          return false;
        }
      },
    };
  }

  /**
   * The door's check that the caller may delete the document `idOrSlug`
   * names, signed delete or not: today the host's policy, the write check.
   */
  private assertMayDelete(
    idOrSlug: string,
    ctx: Context,
  ): Promise<AuthorizedDocumentHandle> {
    return this.assertCanWrite(idOrSlug, ctx);
  }

  /**
   * Stage G's seam: whether the signer of a signed delete may delete one
   * document it removes, by that document's own rules. The reactor asks it
   * for the document the delete names and for each document its CASCADE
   * removes, before anything is written; a throw refuses the whole delete.
   * Until document rules are enforced the door's host-policy check
   * ({@link assertMayDelete}) decides alone, so every document is allowed.
   */
  #documentRulesMayDelete: DeleteAuthorizer = () => Promise.resolve();

  /** Refuses a signed delete that is not the DELETE_DOCUMENT of `idOrSlug`'s document. */
  async #assertSignedDeleteOf(
    idOrSlug: string,
    signedDelete: ActionInput,
    ctx: Context,
  ): Promise<void> {
    const deletes = resolvers.signedDeleteTarget(signedDelete);
    const documentId = (await this.clientsOf(ctx).write.describe(idOrSlug))
      .documentId;
    if (deletes !== documentId) {
      throw new GraphQLError(
        deletes === undefined
          ? `signedDelete is a ${signedDelete.type}, not the DELETE_DOCUMENT of ${documentId}`
          : `signedDelete deletes ${deletes}, not ${documentId}`,
        { extensions: { code: "BAD_USER_INPUT" } },
      );
    }
  }

  /**
   * Returns the drive id when the given identifier (id or slug) refers
   * to a drive document, otherwise undefined. Used by deleteDocument to
   * decide whether to invalidate the drive-ownership cache after a
   * successful delete.
   */
  async #resolveDriveId(
    identifier: string,
    ctx: Context,
  ): Promise<string | undefined> {
    try {
      const target = await this.clientsOf(ctx).write.describe(identifier);
      if (isDriveContainerType(target.documentType)) {
        return target.documentId;
      }
      return undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * Drops the relationship edges whose far-end document the caller cannot read.
   *
   * An edge names two documents, so returning it discloses the far end's id. The
   * document-shaped relationship queries already withhold far-end documents the
   * caller cannot read; the edge-shaped queries have to withhold the same ones,
   * or they become a way to enumerate around that check. Supreme admins read
   * everything, so the per-edge check is skipped for them.
   *
   * The cursor describes where to resume in the underlying unfiltered stream,
   * so it is left as it came. A filtered page is therefore often shorter than
   * the requested limit, and that is the stream continuing rather than a sign
   * it ended.
   */
  private async filterRelationshipEdges<
    TEdge extends { readonly sourceId: string; readonly targetId: string },
    TPage extends { readonly items: ReadonlyArray<TEdge> },
  >(
    page: TPage,
    farEnd: "sourceId" | "targetId",
    ctx: Context,
  ): Promise<TPage> {
    if (this.authorizationService.isSupremeAdmin(ctx.user?.address)) {
      return page;
    }

    const decisions = new Map<string, boolean>();
    const items: TEdge[] = [];
    for (const edge of page.items) {
      const documentId = edge[farEnd];
      let canRead = decisions.get(documentId);
      if (canRead === undefined) {
        canRead = await this.canReadDocument(
          documentId as CanonicalDocumentId,
          ctx,
        );
        decisions.set(documentId, canRead);
      }
      if (canRead) {
        items.push(edge);
      }
    }

    return { ...page, items };
  }

  /**
   * Adds to `forbidden` the canonical document ids in `syncOps` that the caller
   * cannot read, checking each distinct id once. Sync operation document ids are
   * canonical (never slugs), so no resolution is needed.
   */
  async #collectForbiddenDocuments(
    syncOps: ReadonlyArray<{ documentId: string }>,
    forbidden: Set<string>,
    ctx: Context,
  ): Promise<void> {
    const checked = new Set<string>();
    for (const syncOp of syncOps) {
      const documentId = syncOp.documentId;
      if (checked.has(documentId) || forbidden.has(documentId)) continue;
      checked.add(documentId);
      const canRead = await this.canReadDocument(
        documentId as CanonicalDocumentId,
        ctx,
      );
      if (!canRead) forbidden.add(documentId);
    }
  }

  /**
   * Enforces which subject a sync channel answers to, adopting an unclaimed one.
   *
   * A channel is a private queue: it names a collection, and it accumulates
   * exactly the operations one subject is owed, so serving it to a second
   * subject would hand over that subject's cursor as well as its contents. An
   * unbound channel -- created anonymously, or created before binding existed --
   * is claimed by the first authenticated subject to use it, and answers to that
   * address alone thereafter. Adoption is safe precisely because serving
   * withholds rather than consumes: before it was claimed the channel served
   * only what an anonymous subject may read, and everything withheld is still
   * queued for the adopter.
   *
   * The refusal is the shape a read denial takes, so a puller treats it as a
   * signal to authenticate again rather than as a transport failure. Pushes are
   * refused the same way -- a push interacts with the same private queue, and
   * reports the liveness that keeps it from being reclaimed -- but they never
   * adopt, since the push path has no drive check to clear the claimant.
   *
   * Nothing is enforced or adopted without a serving gate: with no gate the
   * channel serves every subject alike, so there is no subject for it to
   * belong to.
   */
  async #bindOrRefuseChannel(
    channelId: string,
    ctx: Context,
    options: { adopt?: boolean; action?: "poll" | "push to" } = {},
  ): Promise<void> {
    if (!this.syncServingGate) return;

    // Claiming a channel is a write, so only a caller the coarse drive check
    // has already cleared may do it. The push path has no such check and asks
    // for refusal alone, or any authenticated address could claim a channel it
    // can never poll and lock its rightful owner out for good.
    const { adopt = true, action = "poll" } = options;

    let remote;
    try {
      remote = this.syncManager.getById(channelId);
    } catch {
      // Not registered yet: touchChannel is about to create it, bound to its
      // creator.
      return;
    }

    const bound = remote.meta.options.boundAddress;
    const address = ctx.user?.address;

    if (bound === undefined) {
      if (adopt && address !== undefined) {
        await this.syncManager.bindRemote(channelId, address);
      }
      return;
    }

    if (bound !== address) {
      throw new ForbiddenError(`to ${action} this sync channel`);
    }
  }

  /** The address a channel created by this request belongs to, if any. */
  #creatorBinding(ctx: Context): string | undefined {
    return this.syncServingGate ? ctx.user?.address : undefined;
  }

  /**
   * Admits the documents a push creates in a drive the caller may write, by
   * writing their rows before the push's checks run.
   *
   * A document a push creates has no rows here: under `defaultProtection` it
   * is protected, it has no owner, and the edge from its drive is unapplied in
   * the same push or in a later one (a pusher may page a document and its edge
   * apart). The checks would refuse it, and the whole push with it. A push is
   * for one collection, a drive's, and that drive is the new document's parent
   * by construction. A caller who may write the drive may create documents in
   * it, as `createDocument` under a parent allows, so each new document gets
   * the rows a GraphQL create writes, owned by the caller: the bearer, not the
   * signer of the operations. The per-operation checks and the check on an
   * edge's target then pass through the owner row. A caller who cannot write
   * the drive gets nothing written and is refused by those checks.
   *
   * Only an id that does not exist in storage is new (a deleted document
   * exists), so a CREATE_DOCUMENT cannot claim an existing document. An id
   * that already has any row here, a protection row or a grant (an earlier
   * push of the same document, an operator's pre-grant), is not new: its rows
   * are left as they are, and the checks decide the push on them. The rows
   * are claimed in the store (`DocumentPermissionService.claimNewDocument`),
   * so of two concurrent pushes of one new id one claims it and the other is
   * decided on the winner's rows. The collection's drive itself is not
   * admitted here: a drive created by a push is admitted only when its id
   * already has rows that let the caller write it (a host such as Vetra Labs
   * pre-grants it) or the caller is an operator, as before.
   *
   * Returns the ids this call claimed, for {@link #withdrawAdmission}.
   */
  async #admitNewDocuments(
    envelopes: ReadonlyArray<SyncEnvelopeInput>,
    ctx: Context,
  ): Promise<string[]> {
    const owner = ctx.user?.address;
    const permissions = this.documentPermissionService;
    if (!owner || !permissions) return [];

    // Each new document's id, with the drive of every channel that carries it.
    const drivesOf = new Map<string, Set<string>>();
    for (const envelope of envelopes) {
      const creates = (envelope.operations ?? []).filter(
        (op) =>
          op.operation.action.type === "CREATE_DOCUMENT" &&
          writtenDocumentId(
            "CREATE_DOCUMENT",
            op.operation.action.input,
            op.context.documentId,
          ) === op.context.documentId,
      );
      if (creates.length === 0) continue;
      const driveId = this.#collectionDriveOf(envelope.channelMeta.id);
      if (driveId === undefined) continue;
      for (const op of creates) {
        const documentId = op.context.documentId;
        if (documentId === driveId) continue;
        const drives = drivesOf.get(documentId) ?? new Set<string>();
        drives.add(driveId);
        drivesOf.set(documentId, drives);
      }
    }
    if (drivesOf.size === 0) return [];

    const writable = new Map<string, boolean>();
    const canWriteDrive = async (driveId: string): Promise<boolean> => {
      let allowed = writable.get(driveId);
      if (allowed === undefined) {
        allowed = await this.authorizationService.canWrite(
          driveId as CanonicalDocumentId,
          owner,
        );
        writable.set(driveId, allowed);
      }
      return allowed;
    };

    const admitted: string[] = [];
    for (const [documentId, drives] of drivesOf) {
      let allowed = true;
      for (const driveId of drives) {
        if (!(await canWriteDrive(driveId))) {
          allowed = false;
          break;
        }
      }
      if (!allowed) continue;
      if (await this.clientsOf(ctx).write.isDocumentIdTaken(documentId)) {
        continue;
      }
      admitted.push(documentId);
    }

    const claimed: string[] = [];
    try {
      for (const documentId of admitted) {
        if (
          await permissions.claimNewDocument(
            documentId,
            owner,
            this.authorizationService.config.defaultProtection,
          )
        ) {
          claimed.push(documentId);
        }
      }
    } catch (error) {
      await this.#withdrawAdmission(claimed, ctx);
      throw error;
    }
    return claimed;
  }

  /**
   * Withdraws the claims {@link #admitNewDocuments} made, for documents whose
   * operations never reached an inbox: the two rows each claim inserted, the
   * owner's grant and the protection row naming the owner. A failure is
   * logged, so the push's own error is the one its caller hears.
   */
  async #withdrawAdmission(
    documentIds: readonly string[],
    ctx: Context,
  ): Promise<void> {
    const owner = ctx.user?.address;
    const permissions = this.documentPermissionService;
    if (!owner || !permissions) return;
    for (const documentId of documentIds) {
      try {
        await permissions.releaseDocumentClaim(documentId, owner);
      } catch (error) {
        this.logger.error(
          "Could not remove the rows written for @documentId, whose push failed: @error",
          documentId,
          error,
        );
      }
    }
  }

  /** The drive of the collection a sync channel is for; undefined without the channel. */
  #collectionDriveOf(channelId: string): string | undefined {
    try {
      return this.syncManager.getById(channelId).meta.collectionId.driveId;
    } catch {
      // No such channel: the push is refused when it is queued.
      return undefined;
    }
  }

  /**
   * The app key's session this host signs its outgoing sync as, its
   * requests' refusals as GraphQL errors; refused on a host that has none.
   */
  #syncSession(): {
    status(): Promise<SyncSessionState>;
    startApproval(o: {
      host: string;
      expiresInDays?: number;
    }): SyncSessionState;
  } {
    const session = this.#remoteSync.session;
    if (!session) {
      throw new GraphQLError(
        "This host does not sign its sync with the app's key: set its switchboard's sync.session to data-folder (PH_SWITCHBOARD_SYNC_SESSION).",
      );
    }
    // A refused request (`SyncSessionRequestError`) is the caller's to read.
    const asGraphQLError = (error: unknown): never => {
      if (error instanceof Error && error.name === "SyncSessionRequestError") {
        throw new GraphQLError(error.message);
      }
      throw error;
    };
    return {
      status: () => session.status().catch(asGraphQLError),
      startApproval: (o) => {
        try {
          return session.startApproval(o);
        } catch (error) {
          return asGraphQLError(error);
        }
      },
    };
  }

  /**
   * The canonical id of the local drive a publish URL's last segment names
   * (an id or a slug here); a publish of anything else is refused.
   */
  async #localDriveId(url: string, ctx: Context): Promise<string> {
    let segment: string;
    try {
      segment = parseDriveUrl(url).driveId;
    } catch {
      throw new GraphQLError(`Not a drive URL: ${url}`);
    }
    let drive;
    try {
      drive = await ctx.clients.read.get(segment, {
        subject: this.viewSubject(ctx),
      });
    } catch (error) {
      if (isNotFoundError(error)) {
        throw new GraphQLError(
          `There is no drive "${segment}" here to publish`,
        );
      }
      throw error;
    }
    if (!isDriveContainerType(drive.header.documentType)) {
      throw new GraphQLError(
        `"${segment}" is a ${drive.header.documentType}, not a drive`,
      );
    }
    return drive.header.id;
  }

  async #createDocument(args: MutationCreateDocumentArgs, ctx: Context) {
    this.logger.debug("createDocument(@args)", args);
    try {
      const parentIdOrSlug = optionalOneOf<string>(
        args,
        "parentIdOrSlug",
        "parentIdentifier",
      );
      if (parentIdOrSlug) {
        const parent = await resolvers.document(this.clientsOf(ctx).read, {
          idOrSlug: parentIdOrSlug,
        });

        await this.assertCanWriteCanonical(
          parent.document.id as CanonicalDocumentId,
          ctx,
        );
      } else {
        this.assertCanCreate(ctx);
      }
      const result = await resolvers.createDocument(
        this.clientsOf(ctx),
        { document: args.document, parentIdOrSlug },
        this.viewSubject(ctx),
      );

      if (result.id && isDriveContainerType(result.documentType)) {
        this.graphqlManager.driveOwnershipCache.add(result.id);
      }

      if (ctx.user?.address && result.id) {
        await this.documentPermissionService?.initializeDocumentProtection(
          result.id,
          ctx.user.address,
          this.authorizationService.config.defaultProtection,
        );
      }

      return result;
    } catch (error) {
      this.logFailure("Error in createDocument(@args): @Error", args, error);
      throw error;
    }
  }

  async #deleteDocument(args: MutationDeleteDocumentArgs, ctx: Context) {
    this.logger.debug("deleteDocument(@args)", args);
    try {
      const handle = await this.assertMayDelete(
        requireOneOf<string>(args, "idOrSlug", "identifier"),
        ctx,
      );
      const idOrSlug = handle.fetchIdentifier;
      if (args.signedDelete) {
        await this.#assertSignedDeleteOf(idOrSlug, args.signedDelete, ctx);
      }

      const driveIdToInvalidate = await this.#resolveDriveId(idOrSlug, ctx);

      const result = await resolvers.deleteDocumentReceipt(
        this.clientsOf(ctx),
        {
          idOrSlug,
          propagate: args.propagate,
          signedDelete: args.signedDelete,
          mayDelete: this.#documentRulesMayDelete,
        },
      );

      if (driveIdToInvalidate) {
        this.graphqlManager.driveOwnershipCache.remove(driveIdToInvalidate);
      }

      return result;
    } catch (error) {
      this.logFailure("Error in deleteDocument(@args): @Error", args, error);
      throw error;
    }
  }

  #jobReader(ctx: Context) {
    const scope = scopeOf(ctx);
    return scope
      ? { getJobStatus: (jobId: string) => scope.readJob(jobId) }
      : this.clientsOf(ctx).read;
  }

  #indexBarrier(token: ConsistencyToken | undefined, ctx: Context | undefined) {
    if (!ctx || !token?.indexBarrier) return null;
    return (
      filterIndexBarrier(token, this.viewSubject(ctx)).indexBarrier ?? null
    );
  }

  override typeDefs = gql(schemaSource);

  override resolvers: Resolvers = {
    ConsistencyToken: {
      indexBarrier: (token, _args, ctx) => {
        if (token.version !== 1 || !token.indexBarrier) return null;
        return this.#indexBarrier(
          {
            ...token,
            version: 1,
            coordinates: [...token.coordinates],
            indexBarrier: token.indexBarrier,
          },
          ctx,
        );
      },
    },
    DriveNode: {
      __resolveType: (node) => driveNodeTypeName(node),
    },

    // Field resolver for PHDocument.operations - fetches operations on demand,
    // pinned to the write when a mutation returned the document
    PHDocument: {
      operations: async (parent, args, ctx: Context) => {
        this.logger.debug(
          "PHDocument.operations(@parent.id, @args)",
          parent.id,
          args,
        );

        await this.assertCanReadCanonical(
          parent.id as CanonicalDocumentId,
          ctx,
        );

        try {
          // Build the filter using the document's id
          const filter = {
            documentIdOrSlug: parent.id,
            branch: args.filter?.branch,
            scopes: args.filter?.scopes,
            actionTypes: args.filter?.actionTypes,
            sinceRevision: args.filter?.sinceRevision,
            timestampFrom: args.filter?.timestampFrom,
            timestampTo: args.filter?.timestampTo,
          };

          return await resolvers.documentOperations(
            this.clientsOf(ctx).read,
            { filter, paging: args.paging },
            this.viewSubject(ctx),
            resolvers.readBackOf(parent)?.token,
          );
        } catch (error) {
          this.logFailure("Error in PHDocument.operations: @Error", error);
          throw error;
        }
      },
    },

    Query: {
      ...indexQueries,
      documentModels: async (_parent, args, ctx: Context) => {
        this.logger.debug("documentModels(@args)", args);
        try {
          return await resolvers.documentModels(this.clientsOf(ctx).read, args);
        } catch (error) {
          this.logFailure("Error in documentModels: @Error", error);
          throw error;
        }
      },

      document: async (_parent, args, ctx: Context) => {
        this.logger.debug("document(@args)", args);
        try {
          const idOrSlug = requireOneOf<string>(args, "idOrSlug", "identifier");
          const handle = await this.assertCanRead(idOrSlug, ctx);
          return await resolvers.document(
            this.clientsOf(ctx).read,
            {
              idOrSlug: handle.fetchIdentifier,
              view: args.view,
              consistency: args.consistency,
            },
            this.viewSubject(ctx),
          );
        } catch (error) {
          this.logFailure("Error in document: @Error", error);
          throw error;
        }
      },

      documentOutgoingRelationships: async (_parent, args, ctx: Context) => {
        this.logger.debug("documentOutgoingRelationships(@args)", args);
        try {
          const sourceIdOrSlug = requireOneOf<string>(
            args,
            "sourceIdOrSlug",
            "sourceIdentifier",
          );
          const handle = await this.assertCanRead(sourceIdOrSlug, ctx);
          return await resolvers.documentOutgoingRelationships(
            this.clientsOf(ctx).read,
            {
              sourceIdOrSlug: handle.fetchIdentifier,
              relationshipType: args.relationshipType,
              view: args.view,
              paging: args.paging,
              consistency: args.consistency,
            },
            this.viewSubject(ctx),
          );
        } catch (error) {
          this.logFailure(
            "Error in documentOutgoingRelationships: @Error",
            error,
          );
          throw error;
        }
      },

      documentIncomingRelationships: async (_parent, args, ctx: Context) => {
        this.logger.debug("documentIncomingRelationships(@args)", args);
        try {
          const targetIdOrSlug = requireOneOf<string>(
            args,
            "targetIdOrSlug",
            "targetIdentifier",
          );
          const handle = await this.assertCanRead(targetIdOrSlug, ctx);
          const result = await resolvers.documentIncomingRelationships(
            this.clientsOf(ctx).read,
            {
              targetIdOrSlug: handle.fetchIdentifier,
              relationshipType: args.relationshipType,
              view: args.view,
              paging: args.paging,
              consistency: args.consistency,
            },
            this.viewSubject(ctx),
          );
          return {
            ...result,
            items: await this.readableByHost(result.items, ctx),
          };
        } catch (error) {
          this.logFailure(
            "Error in documentIncomingRelationships: @Error",
            error,
          );
          throw error;
        }
      },

      documentOutgoingRelationshipEdges: async (
        _parent,
        args,
        ctx: Context,
      ) => {
        this.logger.debug("documentOutgoingRelationshipEdges(@args)", args);
        try {
          const sourceIdOrSlug = requireOneOf<string>(
            args,
            "sourceIdOrSlug",
            "sourceIdentifier",
          );
          const handle = await this.assertCanRead(sourceIdOrSlug, ctx);
          const result = await resolvers.documentOutgoingRelationshipEdges(
            this.clientsOf(ctx).read,
            {
              sourceIdOrSlug: handle.fetchIdentifier,
              relationshipType: args.relationshipType,
              view: args.view,
              paging: args.paging,
              consistency: args.consistency,
            },
            this.viewSubject(ctx),
          );
          return await this.filterRelationshipEdges(result, "targetId", ctx);
        } catch (error) {
          this.logFailure(
            "Error in documentOutgoingRelationshipEdges: @Error",
            error,
          );
          throw error;
        }
      },

      documentIncomingRelationshipEdges: async (
        _parent,
        args,
        ctx: Context,
      ) => {
        this.logger.debug("documentIncomingRelationshipEdges(@args)", args);
        try {
          const targetIdOrSlug = requireOneOf<string>(
            args,
            "targetIdOrSlug",
            "targetIdentifier",
          );
          const handle = await this.assertCanRead(targetIdOrSlug, ctx);
          const result = await resolvers.documentIncomingRelationshipEdges(
            this.clientsOf(ctx).read,
            {
              targetIdOrSlug: handle.fetchIdentifier,
              relationshipType: args.relationshipType,
              view: args.view,
              paging: args.paging,
              consistency: args.consistency,
            },
            this.viewSubject(ctx),
          );
          return await this.filterRelationshipEdges(result, "sourceId", ctx);
        } catch (error) {
          this.logFailure(
            "Error in documentIncomingRelationshipEdges: @Error",
            error,
          );
          throw error;
        }
      },

      findDocuments: async (_parent, args, ctx: Context) => {
        this.logger.debug("findDocuments(@args)", args);
        try {
          const result = await resolvers.findDocuments(
            this.clientsOf(ctx).read,
            { ...args, search: args.search ?? {} },
            this.viewSubject(ctx),
          );

          // Filter results to only include documents the user can read
          return {
            ...result,
            items: await this.readableByHost(result.items, ctx),
          };
        } catch (error) {
          this.logFailure("Error in findDocuments: @Error", error);
          throw error;
        }
      },

      jobStatus: async (_parent, args, ctx: Context) => {
        this.logger.debug("jobStatus(@args)", args);
        try {
          // jobChanges' gate, applied to the job and to every coordinate.
          const admin = this.authorizationService.isSupremeAdmin(
            ctx.user?.address,
          );
          const decisions = new Map<string, Promise<boolean>>();
          const readable = (id: string): Promise<boolean> => {
            let decision = decisions.get(id);
            if (!decision) {
              decision = (async () =>
                (await this.servesDocument(id, ctx)) &&
                (admin ||
                  (await this.canReadDocument(
                    id as CanonicalDocumentId,
                    ctx,
                  ))))();
              decisions.set(id, decision);
            }
            return decision;
          };
          return await resolvers.jobStatus(
            this.#jobReader(ctx),
            args,
            readable,
            readable,
          );
        } catch (error) {
          this.logFailure("Error in jobStatus: @Error", error);
          throw error;
        }
      },

      documentServed: async (_parent, args, ctx: Context) => {
        this.logger.debug("documentServed(@args)", args);
        try {
          return await this.listsDocument(args.idOrSlug, ctx, {
            branch: args.view?.branch ?? undefined,
            scopes: args.view?.scopes ? [...args.view.scopes] : undefined,
          });
        } catch (error) {
          this.logFailure("Error in documentServed: @Error", error);
          throw error;
        }
      },

      driveNodes: async (_parent, args, ctx: Context) => {
        this.logger.debug("driveNodes(@args)", args);
        const source = requireDriveNodeSource(this.graphqlManager.driveNodes);
        return listServedNodes(
          source,
          this.#driveNodeGate(ctx),
          args.driveId,
          "parentFolder" in args ? (args.parentFolder ?? null) : undefined,
          args.paging,
          args.kind,
        );
      },

      driveNode: async (_parent, args, ctx: Context) => {
        this.logger.debug("driveNode(@args)", args);
        const source = requireDriveNodeSource(this.graphqlManager.driveNodes);
        return (
          (await getServedNode(
            source,
            this.#driveNodeGate(ctx),
            args.driveId,
            args.id,
          )) ?? null
        );
      },

      driveDescendants: async (_parent, args, ctx: Context) => {
        this.logger.debug("driveDescendants(@args)", args);
        const source = requireDriveNodeSource(this.graphqlManager.driveNodes);
        return getServedDescendants(
          source,
          this.#driveNodeGate(ctx),
          args.driveId,
          args.root,
        );
      },

      createDefaults: async (_parent, args, ctx: Context) => {
        this.logger.debug("createDefaults(@args)", args);
        try {
          const parentIdOrSlug = args.parentIdOrSlug ?? undefined;
          // Without a parent the answer is host-wide, so nothing is gated.
          if (
            parentIdOrSlug !== undefined &&
            !(await this.listsDocument(parentIdOrSlug, ctx))
          ) {
            throw new ForbiddenError("to read this document");
          }
          return await resolvers.createDefaults(
            this.clientsOf(ctx).read,
            parentIdOrSlug,
            args.documentType ?? undefined,
          );
        } catch (error) {
          this.logFailure("Error in createDefaults: @Error", error);
          throw error;
        }
      },

      undoRedoTargets: async (_parent, args, ctx: Context) => {
        this.logger.debug("undoRedoTargets(@args)", args);
        try {
          const handle = await this.assertCanRead(args.documentIdOrSlug, ctx);
          return await resolvers.undoRedoTargets(
            this.clientsOf(ctx).write,
            {
              documentIdOrSlug: handle.fetchIdentifier,
              scope: args.scope,
              branch: args.branch,
            },
            this.viewSubject(ctx),
          );
        } catch (error) {
          this.logger.error("Error in undoRedoTargets: @Error", error);
          throw error;
        }
      },

      documentOperations: async (_parent, args, ctx: Context) => {
        this.logger.debug("documentOperations(@args)", args);
        try {
          const { documentIdOrSlug, documentId, ...filter } = args.filter;
          const handle = await this.assertCanRead(
            requireOneOf<string>(
              { documentIdOrSlug, documentId },
              "documentIdOrSlug",
              "documentId",
            ),
            ctx,
          );
          return await resolvers.documentOperations(
            this.clientsOf(ctx).read,
            {
              filter: { ...filter, documentIdOrSlug: handle.fetchIdentifier },
              paging: args.paging,
            },
            this.viewSubject(ctx),
          );
        } catch (error) {
          this.logFailure("Error in documentOperations: @Error", error);
          throw error;
        }
      },

      /**
       * Gated on reading the document, the same gate every other read here
       * carries: a verdict is derived from the document's policy, so a caller
       * who may not read the document may not preflight against it either.
       * That gate decides whether the query runs; the answer comes entirely
       * from the reactor's decision model.
       */
      evaluateActions: async (_parent, args, ctx: Context) => {
        this.logger.debug("evaluateActions(@args)", args);
        try {
          const documentIdOrSlug = requireOneOf<string>(
            args,
            "documentIdOrSlug",
            "documentIdentifier",
          );
          const handle = await this.assertCanRead(documentIdOrSlug, ctx);
          return await resolvers.evaluateActions(
            this.clientsOf(ctx).write,
            {
              documentIdOrSlug: handle.fetchIdentifier,
              branch: args.branch,
              candidates: args.candidates,
            },
            this.viewSubject(ctx),
          );
        } catch (error) {
          this.logFailure("Error in evaluateActions: @Error", error);
          throw error;
        }
      },

      syncHolds: async (
        _parent: unknown,
        args: { remoteName?: string | null; documentId?: string | null },
        ctx: Context,
      ) => {
        const address = ctx.user?.address;
        if (!this.authorizationService.isSupremeAdmin(address)) {
          let bound: string | undefined;
          try {
            bound = args.remoteName
              ? this.syncManager.getByName(args.remoteName).meta.options
                  .boundAddress
              : undefined;
          } catch {
            bound = undefined;
          }
          if (address === undefined || bound !== address) {
            throw new ForbiddenError("to list sync holds");
          }
        }
        return resolvers.syncHolds(this.syncManager, args);
      },

      peerAgreement: (
        _parent: unknown,
        args: { collectionId: string },
        ctx: Context,
      ) => {
        const address = ctx.user?.address;
        if (
          !this.authorizationService.isSupremeAdmin(address) &&
          (address === undefined ||
            !this.syncManager
              .list()
              .some(
                (remote) =>
                  remote.meta.collectionId.key === args.collectionId &&
                  remote.meta.options.boundAddress === address,
              ))
        ) {
          throw new ForbiddenError("to read peer agreement");
        }
        return resolvers.peerAgreement(this.syncManager, args);
      },

      // Instance administration: an operator's, whatever the policy (under
      // OPEN isSupremeAdmin admits everyone).
      remotes: async (_parent: unknown, _args: unknown, ctx: Context) => {
        if (!this.authorizationService.isOperator(ctx.user?.address)) {
          throw new ForbiddenError("to list sync remotes");
        }
        try {
          return await resolvers.remotes(
            this.syncManager,
            this.#remoteSync.inspector,
          );
        } catch (error) {
          this.logFailure("Error in remotes: @Error", error);
          throw error;
        }
      },

      syncSessionStatus: async (_parent, _args, ctx: Context) => {
        if (!this.authorizationService.isOperator(ctx.user?.address)) {
          throw new ForbiddenError("to read the sync session");
        }
        return await this.#syncSession().status();
      },

      pollSyncEnvelopes: async (
        _parent: unknown,
        args: {
          channelId: string;
          outboxAck: number;
          outboxLatest: number;
          manifestRevision?: string | null;
          refusals?: ReadonlyArray<resolvers.PollRefusal> | null;
        },
        ctx: Context,
      ) => {
        this.logger.debug("pollSyncEnvelopes(@args)", args);

        try {
          let remote;
          try {
            remote = this.syncManager.getById(args.channelId);
          } catch (error) {
            throw new GraphQLError(
              `Channel not found: ${error instanceof Error ? error.message : "Unknown error"}`,
            );
          }

          // A collection is a drive-level abstraction; its canonical drive id is
          // carried by the collection id (never a slug).
          const driveId = remote.meta.collectionId
            .driveId as CanonicalDocumentId;
          const isAdmin = this.authorizationService.isSupremeAdmin(
            ctx.user?.address,
          );

          // Tier 1: reading any operation in a collection requires read access to
          // the drive it belongs to. No drive read, no document read.
          if (!isAdmin) {
            await this.assertCanReadCanonical(driveId, ctx);
          }

          // Adoption is a write, so it comes after the drive check: a caller
          // this collection refuses must not claim the channel on its way out.
          // `bindRemote` will not rebind, so a stray claim would lock the
          // rightful owner out for good. touchChannel orders these the same way.
          await this.#bindOrRefuseChannel(args.channelId, ctx);

          resolvers.holdPollRefusals(
            this.syncManager,
            args.channelId,
            args.refusals,
          );
          await resolvers.recordPollMarkerRefusals(
            this.syncManager,
            args.channelId,
            args.refusals,
          );
          await resolvers.silenceUnversionedPoll(
            this.syncManager,
            args.channelId,
            args.manifestRevision,
          );

          // Tier 2/3: drop operations and dead letters for documents the caller
          // cannot read individually.
          const forbiddenIds = new Set<string>();
          if (!isAdmin) {
            // A caller who can read a *protected* drive holds a grant that
            // inherits to every in-collection member, so the outbox needs no
            // per-document check. Only a world-readable drive can contain an
            // individually-protected member this caller cannot read.
            const driveWorldReadable = await this.authorizationService.canRead(
              driveId,
              undefined,
            );
            if (driveWorldReadable) {
              await this.#collectForbiddenDocuments(
                remote.channel.outbox.items,
                forbiddenIds,
                ctx,
              );
            }
            // Dead letters can carry documents outside this collection (failed
            // inbox jobs) that the drive gate does not cover, so always filter.
            await this.#collectForbiddenDocuments(
              remote.channel.deadLetter.items,
              forbiddenIds,
              ctx,
            );
          }

          // Tier 2/3 again, from the document's own policy this time. The two
          // verdicts are intersected rather than swapped: every document
          // predating the policy migration reads as uninitialized, so trusting
          // the policy alone would open whatever the host's tables still
          // protect. Held entries are withheld, not consumed, so a grant that
          // widens later serves them whole on the next poll.
          // One snapshot feeds both the gate and the poll. Re-reading the
          // outbox after the gate's awaits would let an entry queued in the
          // meantime through with no verdict attached to it.
          const gate = this.syncServingGate;
          const gated = gate
            ? [
                ...remote.channel.outbox.items,
                ...remote.channel.deadLetter.items,
              ]
            : undefined;
          const heldOpIds =
            gate && gated
              ? await resolvers.collectHeldSyncOperations(
                  gated,
                  gate,
                  this.viewSubject(ctx),
                )
              : new Set<string>();

          return resolvers.pollSyncEnvelopes(
            this.syncManager,
            args,
            forbiddenIds,
            heldOpIds,
            gated && new Set(gated.map((syncOp) => syncOp.id)),
          );
        } catch (error) {
          this.logFailure(
            "Error in pollSyncEnvelopes(@args): @Error",
            args,
            error,
          );
          throw error;
        }
      },
    },

    Mutation: {
      combineIndexBarriers,
      createDocument: (_parent, args, ctx: Context) =>
        this.#createDocument(args, ctx),
      createDocumentWithBarrier: async (_parent, args, ctx: Context) => {
        const document = await this.#createDocument(args, ctx);
        return {
          document,
          indexBarrier: this.#indexBarrier(
            resolvers.readBackOf(document)?.token,
            ctx,
          ),
        };
      },

      createEmptyDocument: async (_parent, args, ctx: Context) => {
        this.logger.debug("createEmptyDocument(@args)", args);
        try {
          const parentIdOrSlug = optionalOneOf<string>(
            args,
            "parentIdOrSlug",
            "parentIdentifier",
          );
          // If creating under a parent, check write permission on parent
          if (parentIdOrSlug) {
            const parent = await resolvers.document(this.clientsOf(ctx).read, {
              idOrSlug: parentIdOrSlug,
            });

            await this.assertCanWriteCanonical(
              parent.document.id as CanonicalDocumentId,
              ctx,
            );
          } else {
            this.assertCanCreate(ctx);
          }
          const result = await resolvers.createEmptyDocument(
            this.clientsOf(ctx),
            { documentType: args.documentType, parentIdOrSlug },
            this.viewSubject(ctx),
          );

          if (result?.id && isDriveContainerType(result.documentType)) {
            this.graphqlManager.driveOwnershipCache.add(result.id);
          }

          // Auto-ownership: set creator as document owner
          if (ctx.user?.address && result?.id) {
            await this.documentPermissionService?.initializeDocumentProtection(
              result.id,
              ctx.user.address,
              this.authorizationService.config.defaultProtection,
            );
          }

          return result;
        } catch (error) {
          this.logFailure(
            "Error in createEmptyDocument(@args): @Error",
            args,
            error,
          );
          throw error;
        }
      },

      execute: async (_parent, args, ctx: Context) => {
        this.logger.debug("execute(@args)", args);
        try {
          const documentIdOrSlug = requireOneOf<string>(
            args,
            "documentIdOrSlug",
            "documentIdentifier",
          );
          // canMutate combines the write + operation checks per action.
          const handle = await this.assertCanApplyActions(
            documentIdOrSlug,
            args.actions,
            ctx,
            args.branch,
          );

          return await resolvers.execute(
            this.clientsOf(ctx),
            {
              documentIdOrSlug: handle.fetchIdentifier,
              actions: args.actions,
              branch: args.branch,
            },
            this.viewSubject(ctx),
          );
        } catch (error) {
          this.logFailure("Error in execute(@args): @Error", args, error);
          throw error;
        }
      },

      executeAsync: async (_parent, args, ctx: Context) => {
        this.logger.debug("executeAsync(@args)", args);
        try {
          const documentIdOrSlug = requireOneOf<string>(
            args,
            "documentIdOrSlug",
            "documentIdentifier",
          );
          const handle = await this.assertCanApplyActions(
            documentIdOrSlug,
            args.actions,
            ctx,
            args.branch,
          );

          return await resolvers.executeAsync(
            this.clientsOf(ctx),
            {
              documentIdOrSlug: handle.fetchIdentifier,
              actions: args.actions,
              branch: args.branch,
            },
            this.#jobReader(ctx),
          );
        } catch (error) {
          this.logFailure("Error in executeAsync(@args): @Error", args, error);
          throw error;
        }
      },

      executeBatch: async (_parent, args, ctx: Context) => {
        this.logger.debug("executeBatch(@args)", args);
        try {
          const creation = resolvers.batchCreationOf(args.jobs);
          if (creation) {
            // The same rule as createDocument: write on a parent, or create.
            if (creation.linkedFrom.length > 0) {
              for (const parent of creation.linkedFrom) {
                await this.assertCanWrite(parent, ctx);
              }
            } else {
              this.assertCanCreate(ctx);
            }
            await resolvers.assertIdAvailable(
              this.clientsOf(ctx).write,
              creation.documentId,
            );

            const result = await resolvers.executeBatch(
              this.clientsOf(ctx).write,
              {
                jobs: args.jobs,
              },
            );
            if (
              result.jobs.some((entry) => entry.job.status !== "READ_READY")
            ) {
              return result;
            }

            if (isDriveContainerType(creation.documentType)) {
              this.graphqlManager.driveOwnershipCache.add(creation.documentId);
            }
            if (ctx.user?.address) {
              await this.documentPermissionService?.initializeDocumentProtection(
                creation.documentId,
                ctx.user.address,
                this.authorizationService.config.defaultProtection,
              );
            }
            return result;
          }

          const upgraded = new Set(
            args.jobs.flatMap(({ documentIdOrSlug, actions }) =>
              actions
                .filter(({ type }) => type === "UPGRADE_DOCUMENT")
                .map(({ type, input }) =>
                  writtenDocumentId(type, input, documentIdOrSlug),
                ),
            ),
          );
          const jobs = [];
          for (const job of args.jobs) {
            const handle = await this.assertCanApplyActions(
              job.documentIdOrSlug,
              job.actions,
              ctx,
              job.branch,
              upgraded,
            );
            jobs.push({ ...job, documentIdOrSlug: handle.fetchIdentifier });
          }

          return await resolvers.executeBatch(this.clientsOf(ctx).write, {
            jobs,
          });
        } catch (error) {
          this.logFailure("Error in executeBatch(@args): @Error", args, error);
          throw error;
        }
      },

      mutateDocument: async (_parent, args, ctx: Context) => {
        this.logger.debug("mutateDocument(@args)", args);
        try {
          // canMutate combines the write + operation checks per action.
          const handle = await this.assertCanApplyActions(
            args.documentIdentifier,
            args.actions,
            ctx,
            args.view?.branch,
          );

          return await resolvers.mutateDocument(
            this.clientsOf(ctx),
            { ...args, documentIdentifier: handle.fetchIdentifier },
            this.viewSubject(ctx),
          );
        } catch (error) {
          this.logFailure(
            "Error in mutateDocument(@args): @Error",
            args,
            error,
          );
          throw error;
        }
      },

      mutateDocumentAsync: async (_parent, args, ctx: Context) => {
        this.logger.debug("mutateDocumentAsync(@args)", args);
        try {
          const handle = await this.assertCanApplyActions(
            args.documentIdentifier,
            args.actions,
            ctx,
            args.view?.branch,
          );

          return await resolvers.mutateDocumentAsync(
            this.clientsOf(ctx).write,
            {
              ...args,
              documentIdentifier: handle.fetchIdentifier,
            },
          );
        } catch (error) {
          this.logFailure(
            "Error in mutateDocumentAsync(@args): @Error",
            args,
            error,
          );
          throw error;
        }
      },

      renameDocument: async (_parent, args, ctx: Context) => {
        this.logger.debug("renameDocument(@args)", args);
        try {
          const documentIdOrSlug = requireOneOf<string>(
            args,
            "documentIdOrSlug",
            "documentIdentifier",
          );
          const handle = await this.assertCanWrite(documentIdOrSlug, ctx);

          return await resolvers.renameDocument(
            this.clientsOf(ctx),
            {
              documentIdOrSlug: handle.fetchIdentifier,
              name: args.name,
              branch: args.branch,
            },
            undefined,
            this.viewSubject(ctx),
          );
        } catch (error) {
          this.logFailure(
            "Error in renameDocument(@args): @Error",
            args,
            error,
          );
          throw error;
        }
      },

      setPreferredEditor: async (_parent, args, ctx: Context) => {
        this.logger.debug("setPreferredEditor(@args)", args);
        try {
          const documentIdOrSlug = requireOneOf<string>(
            args,
            "documentIdOrSlug",
            "documentIdentifier",
          );
          const handle = await this.assertCanWrite(documentIdOrSlug, ctx);

          return await resolvers.setPreferredEditor(
            this.clientsOf(ctx),
            {
              documentIdOrSlug: handle.fetchIdentifier,
              preferredEditor: args.preferredEditor,
              branch: args.branch,
            },
            undefined,
            this.viewSubject(ctx),
          );
        } catch (error) {
          this.logFailure(
            "Error in setPreferredEditor(@args): @Error",
            args,
            error,
          );
          throw error;
        }
      },

      addRelationship: async (_parent, args, ctx: Context) => {
        this.logger.debug("addRelationship(@args)", args);
        try {
          const sourceIdOrSlug = requireOneOf<string>(
            args,
            "sourceIdOrSlug",
            "sourceIdentifier",
          );
          const targetIdOrSlug = requireOneOf<string>(
            args,
            "targetIdOrSlug",
            "targetIdentifier",
          );
          const handle = await this.assertCanWrite(sourceIdOrSlug, ctx);
          await this.assertCanLinkTo(
            targetIdOrSlug,
            args.relationshipType,
            ctx,
          );

          return await resolvers.addRelationship(
            this.clientsOf(ctx),
            {
              sourceIdOrSlug: handle.fetchIdentifier,
              targetIdOrSlug,
              relationshipType: args.relationshipType,
              metadata: args.metadata,
              branch: args.branch,
            },
            this.viewSubject(ctx),
          );
        } catch (error) {
          this.logFailure(
            "Error in addRelationship(@args): @Error",
            args,
            error,
          );
          throw error;
        }
      },

      updateRelationship: async (_parent, args, ctx: Context) => {
        this.logger.debug("updateRelationship(@args)", args);
        try {
          const sourceIdOrSlug = requireOneOf<string>(
            args,
            "sourceIdOrSlug",
            "sourceIdentifier",
          );
          const targetIdOrSlug = requireOneOf<string>(
            args,
            "targetIdOrSlug",
            "targetIdentifier",
          );
          const handle = await this.assertCanWrite(sourceIdOrSlug, ctx);

          return await resolvers.updateRelationship(
            this.clientsOf(ctx),
            {
              sourceIdOrSlug: handle.fetchIdentifier,
              targetIdOrSlug,
              relationshipType: args.relationshipType,
              metadata: args.metadata,
              branch: args.branch,
            },
            this.viewSubject(ctx),
          );
        } catch (error) {
          this.logFailure(
            "Error in updateRelationship(@args): @Error",
            args,
            error,
          );
          throw error;
        }
      },

      removeRelationship: async (_parent, args, ctx: Context) => {
        this.logger.debug("removeRelationship(@args)", args);
        try {
          const sourceIdOrSlug = requireOneOf<string>(
            args,
            "sourceIdOrSlug",
            "sourceIdentifier",
          );
          const targetIdOrSlug = requireOneOf<string>(
            args,
            "targetIdOrSlug",
            "targetIdentifier",
          );
          const handle = await this.assertCanWrite(sourceIdOrSlug, ctx);

          return await resolvers.removeRelationship(
            this.clientsOf(ctx),
            {
              sourceIdOrSlug: handle.fetchIdentifier,
              targetIdOrSlug,
              relationshipType: args.relationshipType,
              branch: args.branch,
            },
            this.viewSubject(ctx),
          );
        } catch (error) {
          this.logFailure(
            "Error in removeRelationship(@args): @Error",
            args,
            error,
          );
          throw error;
        }
      },

      moveRelationship: async (_parent, args, ctx: Context) => {
        this.logger.debug("moveRelationship(@args)", args);
        try {
          const sourceParentIdOrSlug = requireOneOf<string>(
            args,
            "sourceParentIdOrSlug",
            "sourceParentIdentifier",
          );
          const targetParentIdOrSlug = requireOneOf<string>(
            args,
            "targetParentIdOrSlug",
            "targetParentIdentifier",
          );
          const targetIdOrSlug = requireOneOf<string>(
            args,
            "targetIdOrSlug",
            "targetIdentifier",
          );
          const sourceHandle = await this.assertCanWrite(
            sourceParentIdOrSlug,
            ctx,
          );
          const targetHandle = await this.assertCanWrite(
            targetParentIdOrSlug,
            ctx,
          );
          // The move adds an edge to the child under the target parent.
          await this.assertCanLinkTo(
            targetIdOrSlug,
            args.relationshipType,
            ctx,
          );

          return await resolvers.moveRelationship(
            this.clientsOf(ctx),
            {
              sourceParentIdOrSlug: sourceHandle.fetchIdentifier,
              targetParentIdOrSlug: targetHandle.fetchIdentifier,
              targetIdOrSlug,
              relationshipType: args.relationshipType,
              branch: args.branch,
            },
            this.viewSubject(ctx),
          );
        } catch (error) {
          this.logFailure(
            "Error in moveRelationship(@args): @Error",
            args,
            error,
          );
          throw error;
        }
      },

      deleteDocument: async (_parent, args, ctx: Context) => {
        await this.#deleteDocument(args, ctx);
        return true;
      },

      deleteDocumentWithBarrier: async (_parent, args, ctx: Context) => {
        const receipt = await this.#deleteDocument(args, ctx);
        return { indexBarrier: this.#indexBarrier(receipt.token, ctx) };
      },

      deleteDocuments: async (_parent, args, ctx: Context) => {
        this.logger.debug("deleteDocuments(@args)", args);
        try {
          // Check write permission on each document, resolving slugs so the
          // delete targets the same canonical ids the checks authorized.
          const idsOrSlugs: string[] = [];
          for (const idOrSlug of requireOneOf<readonly string[]>(
            args,
            "idsOrSlugs",
            "identifiers",
          )) {
            const handle = await this.assertMayDelete(idOrSlug, ctx);
            idsOrSlugs.push(handle.fetchIdentifier);
          }
          const { signedDeletes } = args;
          if (signedDeletes) {
            if (signedDeletes.length !== idsOrSlugs.length) {
              throw new GraphQLError(
                "signedDeletes needs one signed DELETE_DOCUMENT per document, in the order of idsOrSlugs",
                { extensions: { code: "BAD_USER_INPUT" } },
              );
            }
            for (const [index, idOrSlug] of idsOrSlugs.entries()) {
              await this.#assertSignedDeleteOf(
                idOrSlug,
                signedDeletes[index],
                ctx,
              );
            }
          }
          return await resolvers.deleteDocuments(this.clientsOf(ctx).write, {
            idsOrSlugs,
            propagate: args.propagate,
            signedDeletes,
            mayDelete: this.#documentRulesMayDelete,
          });
        } catch (error) {
          this.logFailure(
            "Error in deleteDocuments(@args): @Error",
            args,
            error,
          );
          throw error;
        }
      },

      touchChannel: async (
        _parent: unknown,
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
        ctx: Context,
      ) => {
        this.logger.debug("touchChannel(@args)", args);

        try {
          // A channel synchronizes a collection, i.e. a drive. Registering one
          // requires read access to that drive; pushed operations are still
          // authorized per-operation in pushSyncEnvelopes. The collection id
          // carries the canonical drive id (never a slug).
          if (!this.authorizationService.isSupremeAdmin(ctx.user?.address)) {
            const driveId = DriveCollectionId.fromKey(args.input.collectionId)
              .driveId as CanonicalDocumentId;
            await this.assertCanReadCanonical(driveId, ctx);
          }

          await this.#bindOrRefuseChannel(args.input.id, ctx);

          return await resolvers.touchChannel(
            this.syncManager,
            args,
            this.#creatorBinding(ctx),
          );
        } catch (error) {
          this.logFailure("Error in touchChannel(@args): @Error", args, error);
          throw error;
        }
      },

      pushSyncEnvelopes: async (_parent, args, ctx: Context) => {
        this.logger.debug("pushSyncEnvelopes(@args)", args);
        // The ids this push claimed for the documents it creates, and the ids
        // whose operations an inbox took: a document whose operations did not
        // arrive leaves no rows behind, one already queued keeps them.
        const admission = {
          documentIds: [] as string[],
          queued: new Set<string>(),
        };

        try {
          // A push claims or proves ownership exactly as a poll does. It has to
          // be checked here rather than left to the per-operation canMutate
          // loop below, because an envelope carrying no operations skips that
          // loop entirely -- and a push stamps channel liveness, so without
          // this anyone who learns a channel id could keep that channel, and
          // the operations it is holding, alive for good.
          const boundChannelIds = new Set<string>();
          for (const envelope of args.envelopes) {
            const channelId = envelope.channelMeta.id;
            if (boundChannelIds.has(channelId)) continue;
            boundChannelIds.add(channelId);
            await this.#bindOrRefuseChannel(channelId, ctx, {
              adopt: false,
              action: "push to",
            });
          }

          // A document this push creates in a drive the caller writes gets its
          // rows now, so the checks below pass through its owner row.
          admission.documentIds = await this.#admitNewDocuments(
            args.envelopes,
            ctx,
          );

          // The rules assertCanApplyActions follows: canMutate per distinct
          // (document, action type) for the operation's own document and, for a
          // document-scope action, the document its input names; a new edge's
          // target per distinct (target, required level). Ids here are
          // canonical ids supplied by the sync protocol (never slugs) and may
          // reference documents not yet materialized locally, so they are
          // checked without slug resolution. Nested maps rather than joined
          // keys: a separator could be forged to collide two distinct pairs
          // and skip a check.
          const checked = new Map<string, Set<string>>();
          const firstTime = (key: string, kind: string): boolean => {
            let kinds = checked.get(key);
            if (!kinds) {
              kinds = new Set<string>();
              checked.set(key, kinds);
            }
            if (kinds.has(kind)) return false;
            kinds.add(kind);
            return true;
          };
          for (const envelope of args.envelopes) {
            for (const op of envelope.operations ?? []) {
              const action = op.operation.action;
              const operationType = action.type;
              const own = op.context.documentId;
              const writes = writtenDocumentId(
                operationType,
                action.input,
                own,
              );
              for (const documentId of writes === own ? [own] : [own, writes]) {
                if (!firstTime(documentId, `mutate:${operationType}`)) continue;
                await this.assertCanExecuteOperationCanonical(
                  documentId as CanonicalDocumentId,
                  operationType,
                  ctx,
                );
              }

              const edge = newEdge(operationType, action.input);
              if (!edge) continue;
              const read =
                typeof edge.relationshipType === "string" &&
                edge.relationshipType !== INHERITING_RELATIONSHIP;
              if (
                !firstTime(edge.targetId, read ? "link:read" : "link:write")
              ) {
                continue;
              }
              const target = edge.targetId as CanonicalDocumentId;
              if (read) {
                await this.assertCanReadCanonical(target, ctx);
              } else {
                await this.assertCanWriteCanonical(target, ctx);
              }
            }
          }

          // Convert readonly arrays to mutable arrays for the resolver
          const mutableArgs = {
            envelopes: args.envelopes.map((envelope) => ({
              type: envelope.type,
              channelMeta: { id: envelope.channelMeta.id },
              operations: envelope.operations
                ? envelope.operations.map((op) => ({
                    operation: op.operation,
                    context: {
                      documentId: op.context.documentId,
                      documentType: op.context.documentType,
                      scope: op.context.scope,
                      branch: op.context.branch,
                      ordinal: op.context.ordinal,
                    },
                  }))
                : null,
              cursor: envelope.cursor
                ? {
                    remoteName: envelope.cursor.remoteName,
                    cursorOrdinal: envelope.cursor.cursorOrdinal,
                    lastSyncedAtUtcMs: envelope.cursor.lastSyncedAtUtcMs,
                  }
                : null,
              key: envelope.key ?? undefined,
              dependsOn: envelope.dependsOn
                ? [...envelope.dependsOn]
                : undefined,
            })),
          };

          return await resolvers.pushSyncEnvelopes(
            this.syncManager,
            mutableArgs,
            (documentIds) => {
              for (const documentId of documentIds) {
                admission.queued.add(documentId);
              }
            },
          );
        } catch (error) {
          await this.#withdrawAdmission(
            admission.documentIds.filter((id) => !admission.queued.has(id)),
            ctx,
          );
          this.logFailure(
            "Error in pushSyncEnvelopes(@args): @Error",
            args,
            error,
          );
          throw error;
        }
      },

      addRemoteDrive: async (_parent, args, ctx: Context) => {
        if (!this.authorizationService.isOperator(ctx.user?.address)) {
          throw new ForbiddenError("to add a remote drive");
        }
        logAdministration(
          administrationLogger,
          `added remote drive ${args.url}`,
          ctx.user,
        );
        try {
          return await resolvers.addRemoteDrive(
            this.syncManager,
            this.#remoteSync,
            args,
          );
        } catch (error) {
          this.logFailure(
            "Error in addRemoteDrive(@args): @Error",
            args,
            error,
          );
          throw error;
        }
      },

      publishDrive: async (_parent, args, ctx: Context) => {
        if (!this.authorizationService.isOperator(ctx.user?.address)) {
          throw new ForbiddenError("to publish a drive");
        }
        logAdministration(
          administrationLogger,
          `published drive to ${args.url}`,
          ctx.user,
        );
        try {
          const driveId = await this.#localDriveId(args.url, ctx);
          return await resolvers.publishDrive(
            this.syncManager,
            this.#remoteSync.inspector,
            { url: args.url, driveId },
          );
        } catch (error) {
          this.logFailure("Error in publishDrive(@args): @Error", args, error);
          throw error;
        }
      },

      removeRemoteDrive: async (_parent, args, ctx: Context) => {
        if (!this.authorizationService.isOperator(ctx.user?.address)) {
          throw new ForbiddenError("to remove a remote drive");
        }
        logAdministration(
          administrationLogger,
          `removed remote ${args.name}`,
          ctx.user,
        );
        try {
          return await resolvers.removeRemoteDrive(this.syncManager, args);
        } catch (error) {
          this.logFailure(
            "Error in removeRemoteDrive(@args): @Error",
            args,
            error,
          );
          throw error;
        }
      },

      syncSessionApproval: (_parent, args, ctx: Context) => {
        if (!this.authorizationService.isOperator(ctx.user?.address)) {
          throw new ForbiddenError("to approve the sync session");
        }
        const session = this.#syncSession();
        logAdministration(
          administrationLogger,
          `asked for the approval of the app key's sync credential for ${args.host}`,
          ctx.user,
        );
        return session.startApproval({
          host: args.host,
          ...(args.expiresInDays == null
            ? {}
            : { expiresInDays: args.expiresInDays }),
        });
      },
    },

    Subscription: {
      subscribeIndex: {
        subscribe: subscribeIndex,
        resolve: resolveIndexUpdate,
      },
      documentChanges: {
        // Each subscriber reads the reactor's feed as its own subject, so the
        // client withholds what the policy refuses it. The predicate adds the
        // host's legacy check; both transports share this resolver.
        subscribe: (
          rootValue: unknown,
          args: {
            search?: { type?: string | null; parentId?: string | null } | null;
          },
          ctx: Context,
          info: unknown,
        ) => {
          this.logger.debug("documentChanges subscription started");
          const filtered = withFilter<
            DocumentChangesPayload,
            {
              search?: {
                type?: string | null;
                parentId?: string | null;
              } | null;
            },
            Context
          >(
            () => this.documentChanges.subscribe(this.viewSubject(ctx)),
            // Decided as the subscriber: a host session's in its scope.
            asSubscriber(async (payload, filterArgs, filterCtx) => {
              if (!payload) return false;

              const search = {
                type: filterArgs?.search?.type ?? undefined,
                parentId: filterArgs?.search?.parentId ?? undefined,
              };
              if (!matchesSearchFilter(payload.documentChanges, search)) {
                return false;
              }

              if (
                this.authorizationService.isSupremeAdmin(
                  filterCtx?.user?.address,
                )
              ) {
                return true;
              }

              const documentIds = collectChangedDocumentIds(
                payload.documentChanges,
              );
              if (documentIds.length === 0) return false;
              for (const documentId of documentIds) {
                const canRead = await this.canReadDocument(
                  documentId as CanonicalDocumentId,
                  filterCtx as Context,
                );
                if (!canRead) return false;
              }
              return true;
            }),
          );
          return filtered(rootValue as DocumentChangesPayload, args, ctx, info);
        },
        resolve: (payload: DocumentChangesPayload) => {
          return toGqlDocumentChangeEvent(payload.documentChanges);
        },
      },

      jobChanges: {
        // Drop events unless the subscriber can read the job's document.
        subscribe: (
          rootValue: unknown,
          args: { jobId: string },
          ctx: Context,
          info: unknown,
        ) => {
          this.logger.debug("jobChanges(@args) subscription started", args);
          const filtered = withFilter<
            JobChangesPayload,
            { jobId: string },
            Context
          >(
            () => {
              ensureJobSubscription(this.clientsOf(ctx).read, args.jobId);
              return getPubSub().asyncIterableIterator<JobChangesPayload>(
                SUBSCRIPTION_TRIGGERS.JOB_CHANGES,
              );
            },
            asSubscriber(async (payload, filterArgs, filterCtx) => {
              if (!payload || !filterArgs) return false;
              if (!matchesJobFilter(payload, filterArgs)) return false;
              if (
                !(await this.servesDocument(
                  payload.documentId,
                  filterCtx as Context,
                ))
              ) {
                return false;
              }

              if (
                this.authorizationService.isSupremeAdmin(
                  filterCtx?.user?.address,
                )
              ) {
                return true;
              }

              if (!payload.documentId) return false;
              return this.canReadDocument(
                payload.documentId as CanonicalDocumentId,
                filterCtx as Context,
              );
            }),
          );
          return filtered(rootValue as JobChangesPayload, args, ctx, info);
        },
        resolve: (payload: JobChangesPayload) => {
          return payload.jobChanges;
        },
      },
    },
  };

  override onSetup(): Promise<void> {
    this.logger.debug("Setting up ReactorSubgraph");

    return Promise.resolve();
  }
}
