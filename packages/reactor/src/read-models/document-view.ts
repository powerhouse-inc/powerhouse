import {
  localWriter,
  isIndexStoreCurrent,
  guardLocalEpoch,
  unavailable,
} from "../indexes/recovery/fence.js";
import { declareIndexWriter } from "../indexes/writer.js";
import type {
  DocumentOperations,
  OperationWithContext,
  PHAuthState,
  PHDocument,
  PHDocumentHeader,
} from "@powerhousedao/shared/document-model";
import {
  createAuthState,
  isDenied,
  isPurgeMarker,
  withScopeRevisions,
} from "@powerhousedao/shared/document-model";
import type { DeleteDocumentActionInput } from "@powerhousedao/shared/document-model";
import { childLogger, type ILogger } from "document-model";
import type { Kysely, Transaction } from "kysely";
import { v4 as uuidv4 } from "uuid";
import type { IOperationIndex } from "../cache/operation-index-types.js";
import type { IWriteCache } from "../cache/write/interfaces.js";
import type { IConsistencyTracker } from "../shared/consistency-tracker.js";
import { DocumentNotFoundError } from "../shared/errors.js";
import {
  identityFromDocumentState,
  resolvableSlug,
} from "../shared/document-identity.js";
import {
  recordFirstSeed,
  snapshotMetadata,
  sourceVersion,
} from "../indexes/provenance.js";
import { DOCUMENT_VIEW_READ_MODEL } from "./names.js";
import type {
  ConsistencyToken,
  PagedResults,
  PagingOptions,
} from "../shared/types.js";
import {
  DocumentExistence,
  type IDocumentView,
  type IOperationStore,
  type ViewFilter,
} from "../storage/interfaces.js";
import type { Database as StorageDatabase } from "../storage/kysely/types.js";
import {
  BaseReadModel,
  defaultReadModelIndexingConfig,
  type ReadModelIndexingConfig,
} from "./base-read-model.js";
import type {
  DocumentViewDatabase,
  InsertableDocumentSnapshot,
} from "./types.js";

type Database = StorageDatabase & DocumentViewDatabase;

/**
 * A snapshot carries no operation history: each scope the document has maps
 * to an empty list, so `operations[scope]` is an array as the type says.
 */
function emptyOperations(
  state: Record<string, unknown>,
  header: PHDocumentHeader,
): DocumentOperations {
  const scopes = new Set([
    ...Object.keys(state),
    ...Object.keys(header.revision),
  ]);
  return Object.fromEntries([...scopes].map((scope) => [scope, []]));
}

/** JSON.stringify writes a lone surrogate as an escape, or leaves it raw. */
const LONE_SURROGATE_ESCAPE = /\\u[dD][89a-fA-F][0-9a-fA-F]{2}/;

/**
 * Replaces lone surrogates in a parsed state's strings and keys with U+FFFD,
 * in place. jsonb rejects them ("invalid input syntax for type json"), so a
 * reducer that cuts a string inside a surrogate pair would otherwise fail every
 * commit of its document and hold the cursor below it for good. `source` is the
 * JSON text the value came from; most states skip the walk on its check.
 */
function withWellFormedStrings(value: unknown, source: string): unknown {
  if (source.isWellFormed() && !LONE_SURROGATE_ESCAPE.test(source)) {
    return value;
  }
  return toWellFormedDeep(value);
}

function toWellFormedDeep(value: unknown): unknown {
  if (typeof value === "string") return value.toWellFormed();
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      value[i] = toWellFormedDeep(value[i]);
    }
    return value;
  }
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      const fixed = toWellFormedDeep(record[key]);
      const wellFormedKey = key.toWellFormed();
      if (wellFormedKey !== key) delete record[key];
      record[wellFormedKey] = fixed;
    }
  }
  return value;
}

/**
 * What a single-document read of a deleted document returns. A listing omits a
 * deleted document under either value.
 */
export enum DeletedDocumentRead {
  /**
   * The document reads as missing: `get` throws and `resolveIdOrSlug` does not
   * match its id.
   */
  NotFound = "NotFound",
  /**
   * The document's state as of the deletion, with `state.document.isDeleted`
   * telling the caller what it holds. Only meaningful with `documentDecisions`,
   * which is what makes deletion positional.
   */
  StateAtDeletion = "StateAtDeletion",
}

export class KyselyDocumentView extends BaseReadModel implements IDocumentView {
  static override readonly commitsInFenceTransaction = true;

  private _db: Kysely<Database>;
  private readonly logger: ILogger = childLogger([
    "reactor",
    "read-model",
    DOCUMENT_VIEW_READ_MODEL,
  ]);

  constructor(
    db: Kysely<Database>,
    private operationStore: IOperationStore,
    operationIndex: IOperationIndex,
    writeCache: IWriteCache,
    consistencyTracker: IConsistencyTracker,
    private readonly deletedDocumentRead: DeletedDocumentRead,
    indexing: ReadModelIndexingConfig = defaultReadModelIndexingConfig,
  ) {
    super(
      db as unknown as Kysely<DocumentViewDatabase>,
      operationIndex,
      writeCache,
      consistencyTracker,
      {
        readModelId: DOCUMENT_VIEW_READ_MODEL,
        rebuildStateOnInit: true,
        indexing,
        replayStreamSuffix: false,
        purgeFence: "locked",
        applySkippedWhenSupported: true,
      },
    );
    this._db = db;
  }

  /**
   * Indexes committed operations into DocumentSnapshot rows. CREATE_DOCUMENT
   * only seeds header/document/auth. UPGRADE_DOCUMENT reindexes every scope
   * present in resultingState when the operation vouches for them — a seed
   * carrying initialState or a migration stamped with the __migrated marker
   * — since the upgrade reducer may have reshaped any of them; upgrades
   * without either fall back to header/document/auth, because their sibling
   * echoes may be stale. All other action types index only header and their
   * own scope.
   *
   * Every row accepts a write only from an operation whose global ordinal is
   * at least the one the row already carries, so an older duplicate from a
   * sweep, boot replay or chunk interleave never rolls a scope back.
   */
  protected override async commitOperations(
    items: OperationWithContext[],
    fenced?: Transaction<DocumentViewDatabase>,
  ): Promise<void> {
    const write = async (trx: Transaction<Database>) => {
      const writer = localWriter(this._db);
      if (writer) await guardLocalEpoch(this._db, trx);
      let writerDeclared = false;
      for (const item of items) {
        const { operation, context } = item;
        // Its rows went in the purge transaction; the marker writes none back.
        if (isPurgeMarker(operation)) continue;
        const {
          documentId,
          scope,
          branch,
          documentType,
          resultingState,
          ordinal,
        } = context;
        const { index, hash } = operation;

        if (!resultingState) {
          throw new Error(
            `Missing resultingState in context for operation ${operation.id || "unknown"}. ` +
              `IDocumentView requires resultingState from upstream - it does not rebuild documents.`,
          );
        }

        let fullState: Record<string, unknown>;
        try {
          fullState = withWellFormedStrings(
            JSON.parse(resultingState),
            resultingState,
          ) as Record<string, unknown>;
        } catch (error) {
          throw new Error(
            `Failed to parse resultingState for operation ${operation.id || "unknown"}: ${error instanceof Error ? error.message : String(error)}`,
            { cause: error },
          );
        }

        if (!writerDeclared) {
          await declareIndexWriter(
            trx,
            items.map((item) => item.context.documentId),
          );
          writerDeclared = true;
        }
        const operationType = operation.action.type;

        // A refused operation holds its index and changes nothing, so it must
        // not carry its action type's side effects. A refused DELETE_DOCUMENT
        // is the case that matters: taking the branch below would hide the
        // document from every listing and destroy its slug mapping, with
        // nothing in any path to put either back.
        const denied = isDenied(operation);

        // Non-header ops carry a denormalized header echo with possibly stale
        // `meta`; only header-scope ops and CREATE/UPGRADE/DELETE may write it.
        const preserveHeaderMeta =
          denied ||
          (operationType !== "CREATE_DOCUMENT" &&
            operationType !== "UPGRADE_DOCUMENT" &&
            operationType !== "DELETE_DOCUMENT" &&
            scope !== "header");

        // Likewise for `name`: SET_NAME is a global op, so only SET_NAME,
        // global ops and CREATE/UPGRADE echo the current name.
        const preserveHeaderName =
          denied ||
          (operationType !== "CREATE_DOCUMENT" &&
            operationType !== "UPGRADE_DOCUMENT" &&
            operationType !== "SET_NAME" &&
            scope !== "global");

        // And `slug`: only SET_SLUG changes it, and every other operation
        // echoes the slug the document was created with.
        const preserveHeaderSlug =
          denied ||
          (operationType !== "CREATE_DOCUMENT" && operationType !== "SET_SLUG");

        if (operationType === "DELETE_DOCUMENT" && !denied) {
          const now = new Date();
          await trx
            .updateTable("DocumentSnapshot")
            .set({
              isDeleted: true,
              deletedAt: now,
              lastOperationIndex: index,
              lastOperationHash: hash,
              lastOperationOrdinal: ordinal,
              lastUpdatedAt: now,
            })
            .where("documentId", "=", documentId)
            .where("branch", "=", branch)
            .where("lastOperationOrdinal", "<=", ordinal)
            .execute();

          // The content has to say so too, or a caller served the boundary state
          // would get state claiming the document is live.
          const deletedDocumentScope = (
            fullState as Record<string, unknown> | undefined
          )?.document;
          if (deletedDocumentScope !== undefined) {
            await trx
              .updateTable("DocumentSnapshot")
              .set({ content: deletedDocumentScope })
              .where("documentId", "=", documentId)
              .where("branch", "=", branch)
              .where("scope", "=", "document")
              .where("lastOperationOrdinal", "<=", ordinal)
              .execute();
          }

          const input = operation.action.input as DeleteDocumentActionInput;
          if (!input.keepSlug) {
            await trx
              .deleteFrom("SlugMapping")
              .where("documentId", "=", documentId)
              .where("branch", "=", branch)
              .execute();
          }

          continue;
        }

        const migrated =
          !denied &&
          operationType === "UPGRADE_DOCUMENT" &&
          fullState.__migrated === true;
        let scopesToIndex: Array<[string, unknown]>;

        if (operationType === "CREATE_DOCUMENT") {
          scopesToIndex = Object.entries(fullState).filter(
            ([key]) => key === "header" || key === "document" || key === "auth",
          );
        } else if (operationType === "UPGRADE_DOCUMENT") {
          // Sibling-scope echoes are only trustworthy when the operation
          // itself defines them: a seed carrying initialState, or a migration
          // whose executor vouched (via the __migrated marker) that it
          // fetched every scope fresh. Upgrades persisted by executors that
          // never fetched sibling scopes echo whatever stale state the write
          // cache held, and indexing those would clobber good snapshots.
          const upgradeInput = operation.action.input as {
            initialState?: unknown;
          };
          const scopesVouchedFor =
            migrated || (!denied && upgradeInput.initialState !== undefined);
          delete fullState.__migrated;

          scopesToIndex = scopesVouchedFor
            ? Object.entries(fullState)
            : Object.entries(fullState).filter(
                ([key]) =>
                  key === "header" || key === "document" || key === "auth",
              );
        } else {
          scopesToIndex = [];

          if (fullState.header !== undefined) {
            scopesToIndex.push(["header", fullState.header]);
          }

          if (fullState[scope] !== undefined) {
            scopesToIndex.push([scope, fullState[scope]]);
          } else {
            // An operation whose resultingState lacks its own scope is never
            // legitimate, and writing {} over the row turns the upstream shape
            // bug into silent data loss that passes every consistency check.
            // Keep the existing snapshot and move past the operation; a throw
            // here would park the cursor for every document behind this one.
            this.logger.warn(
              `refusing to index ${documentId} scope "${scope}" at operation ${index}: ` +
                `resultingState carries no "${scope}" key; leaving the existing snapshot intact`,
            );
          }
        }

        for (const [scopeName, scopeState] of scopesToIndex) {
          // Same rule as the missing-key case above: a scope state that is
          // not an object is malformed input, and substituting {} would write
          // a well-formed empty row that passes every consistency check.
          if (typeof scopeState !== "object" || scopeState === null) {
            this.logger.warn(
              `refusing to index ${documentId} scope "${scopeName}" at operation ${index}: ` +
                `resultingState carries a non-object "${scopeName}" value; leaving the existing snapshot intact`,
            );
            continue;
          }

          // The previous `content` is the whole prior scope state - hundreds of
          // kilobytes of jsonb on a large drive - and only the header-meta
          // carry-over below reads it. Selecting it unconditionally made every
          // write pay to decompress and ship a copy of the state it was about
          // to overwrite.
          const needsExistingContent =
            scopeName === "header" &&
            (preserveHeaderMeta || preserveHeaderName || preserveHeaderSlug);

          const existingSnapshot = await trx
            .selectFrom("DocumentSnapshot")
            .select([
              "slug",
              "name",
              "isDeleted",
              "snapshotVersion",
              "metadata",
              "lastOperationOrdinal",
            ])
            .$if(needsExistingContent, (qb) => qb.select("content"))
            .where("documentId", "=", documentId)
            .where("scope", "=", scopeName)
            .where("branch", "=", branch)
            .executeTakeFirst();

          // An older operation carries stale state for the whole scope.
          if (
            existingSnapshot !== undefined &&
            existingSnapshot.lastOperationOrdinal > ordinal
          ) {
            continue;
          }

          let firstSeed = false;
          if (
            !existingSnapshot &&
            (scopeName === "global" || scopeName === "local") &&
            operationType !== "UPGRADE_DOCUMENT"
          ) {
            if (denied || operation.error !== undefined) continue;
            const creation = await trx
              .selectFrom("DocumentSnapshot")
              .select(["id", "metadata"])
              .where("documentId", "=", documentId)
              .where("branch", "=", branch)
              .where("scope", "=", "document")
              .where("lastOperationOrdinal", "<=", ordinal)
              .forUpdate()
              .executeTakeFirst();
            const marked = recordFirstSeed(creation?.metadata, scopeName);
            if (creation && marked) {
              firstSeed =
                marked.indexSource.executed ===
                sourceVersion(fullState.document);
              await trx
                .updateTable("DocumentSnapshot")
                .set({ metadata: marked })
                .where("id", "=", creation.id)
                .execute();
            }
          }
          const metadata = snapshotMetadata(
            scopeName,
            existingSnapshot,
            fullState.document,
            operation.action,
            denied || operation.error !== undefined,
            migrated,
            firstSeed,
          );
          const newState = scopeState as Record<string, unknown>;

          let slug: string | null = existingSnapshot?.slug ?? null;
          let name: string | null = existingSnapshot?.name ?? null;

          if (scopeName === "header") {
            ({ slug, name } = identityFromDocumentState(
              { header: newState },
              { slug, name },
              {
                preserveName: preserveHeaderName,
                preserveSlug: preserveHeaderSlug,
              },
            ));

            if (needsExistingContent && existingSnapshot) {
              const existingHeader = existingSnapshot.content as Record<
                string,
                unknown
              >;
              if (preserveHeaderMeta && "meta" in existingHeader) {
                newState.meta = existingHeader.meta;
              }
              if (preserveHeaderName && "name" in existingHeader) {
                newState.name = existingHeader.name;
              }
              if (preserveHeaderSlug && "slug" in existingHeader) {
                newState.slug = existingHeader.slug;
              }
            }

            // Never for a deleted document. Deleting removes its SlugMapping
            // rows, and resolveIdOrSlug relies on that to keep the slug branch
            // from reaching one: re-inserting here would make the document
            // resolvable by slug again, and the upsert would take the slug from
            // a live document that has since claimed it.
            const mappedSlug = resolvableSlug(slug, documentId);
            if (operationType === "SET_SLUG" && !denied) {
              await trx
                .deleteFrom("SlugMapping")
                .where("documentId", "=", documentId)
                .where("branch", "=", branch)
                .execute();
            }
            if (mappedSlug && !existingSnapshot?.isDeleted) {
              await trx
                .insertInto("SlugMapping")
                .values({
                  slug: mappedSlug,
                  documentId,
                  scope: scopeName,
                  branch,
                })
                .onConflict((oc) =>
                  oc.column("slug").doUpdateSet({
                    documentId,
                    scope: scopeName,
                    branch,
                  }),
                )
                .execute();
            }
          }

          if (existingSnapshot) {
            await trx
              .updateTable("DocumentSnapshot")
              .set({
                lastOperationIndex: index,
                lastOperationHash: hash,
                lastOperationOrdinal: ordinal,
                lastUpdatedAt: new Date(),
                snapshotVersion: existingSnapshot.snapshotVersion + 1,
                content: newState,
                metadata,
                slug,
                name,
              })
              .where("documentId", "=", documentId)
              .where("scope", "=", scopeName)
              .where("branch", "=", branch)
              // Repeats the guard where the database can enforce it.
              .where("lastOperationOrdinal", "<=", ordinal)
              .execute();
          } else {
            const snapshot: InsertableDocumentSnapshot = {
              id: uuidv4(),
              documentId,
              slug,
              name,
              scope: scopeName,
              branch,
              content: newState,
              documentType,
              lastOperationIndex: index,
              lastOperationHash: hash,
              lastOperationOrdinal: ordinal,
              identifiers: null,
              metadata,
              deletedAt: null,
            };

            await trx.insertInto("DocumentSnapshot").values(snapshot).execute();
          }
        }
      }
      if (writer && !isIndexStoreCurrent(this._db)) unavailable();
    };

    if (fenced) {
      await write(fenced as unknown as Transaction<Database>);
      return;
    }
    await this._db.transaction().execute(write);
  }

  async exists(
    documentIds: string[],
    existence: DocumentExistence,
    consistencyToken?: ConsistencyToken,
    signal?: AbortSignal,
  ): Promise<boolean[]> {
    if (consistencyToken) {
      await this.waitForConsistency(consistencyToken, undefined, signal);
    }

    if (signal?.aborted) {
      throw new Error("Operation aborted");
    }

    if (documentIds.length === 0) {
      return [];
    }

    const existingIds =
      existence === DocumentExistence.IncludingDeleted
        ? await this.idsWithStreams(documentIds, signal)
        : await this.liveIds(documentIds);

    return documentIds.map((id) => existingIds.has(id));
  }

  async get<TDocument extends PHDocument>(
    documentId: string,
    view?: ViewFilter,
    consistencyToken?: ConsistencyToken,
    signal?: AbortSignal,
  ): Promise<TDocument> {
    return this.readDocument<TDocument>(
      documentId,
      view,
      this.deletedDocumentRead,
      consistencyToken,
      signal,
    );
  }

  async getIncludingDeleted<TDocument extends PHDocument>(
    documentId: string,
    view?: ViewFilter,
    consistencyToken?: ConsistencyToken,
    signal?: AbortSignal,
  ): Promise<TDocument> {
    return this.readDocument<TDocument>(
      documentId,
      view,
      DeletedDocumentRead.StateAtDeletion,
      consistencyToken,
      signal,
    );
  }

  async getMany<TDocument extends PHDocument>(
    documentIds: string[],
    view?: ViewFilter,
    consistencyToken?: ConsistencyToken,
    signal?: AbortSignal,
  ): Promise<TDocument[]> {
    if (documentIds.length === 0) {
      return [];
    }

    if (consistencyToken) {
      await this.waitForConsistency(consistencyToken, undefined, signal);
    }

    if (signal?.aborted) {
      throw new Error("Operation aborted");
    }

    const branch = view?.branch || "main";

    let scopesToQuery: string[];
    if (view?.scopes && view.scopes.length > 0) {
      scopesToQuery = [...new Set(["header", "document", ...view.scopes])];
    } else {
      scopesToQuery = [];
    }

    let query = this._db
      .selectFrom("DocumentSnapshot")
      .selectAll()
      .where("documentId", "in", documentIds)
      .where("branch", "=", branch)
      .where("isDeleted", "=", false);

    if (scopesToQuery.length > 0) {
      query = query.where("scope", "in", scopesToQuery);
    }

    const allSnapshots = await query.execute();

    if (signal?.aborted) {
      throw new Error("Operation aborted");
    }

    const snapshotsByDocId = new Map<string, typeof allSnapshots>();
    for (const snapshot of allSnapshots) {
      const existing = snapshotsByDocId.get(snapshot.documentId) || [];
      existing.push(snapshot);
      snapshotsByDocId.set(snapshot.documentId, existing);
    }

    const foundDocumentIds = [...snapshotsByDocId.keys()];
    const revisionsByDocId = this.operationStore.getRevisionsMany
      ? await this.operationStore.getRevisionsMany(
          foundDocumentIds,
          branch,
          signal,
        )
      : new Map(
          await Promise.all(
            foundDocumentIds.map(
              async (id) =>
                [
                  id,
                  await this.operationStore.getRevisions(id, branch, signal),
                ] as const,
            ),
          ),
        );

    if (signal?.aborted) {
      throw new Error("Operation aborted");
    }

    const documents: TDocument[] = [];
    for (const documentId of documentIds) {
      const snapshots = snapshotsByDocId.get(documentId);
      if (!snapshots || snapshots.length === 0) {
        continue;
      }

      const headerSnapshot = snapshots.find((s) => s.scope === "header");
      if (!headerSnapshot) {
        continue;
      }

      const header = headerSnapshot.content as PHDocumentHeader;
      const revisions = revisionsByDocId.get(documentId);
      if (revisions) {
        header.revision = revisions.revision;
        header.lastModifiedAtUtcIso = revisions.latestTimestamp;
      }

      const state: Record<string, unknown> = {};
      for (const snapshot of snapshots) {
        if (snapshot.scope === "header") {
          continue;
        }
        // snapshot rows written before PHAuthState had a version carry auth: {}
        state[snapshot.scope] =
          snapshot.scope === "auth"
            ? createAuthState(snapshot.content as Partial<PHAuthState>)
            : snapshot.content;
      }
      header.revision = withScopeRevisions(header.revision, state);

      const document: PHDocument = {
        header,
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        state: state as any,
        operations: emptyOperations(state, header),
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        initialState: state as any,
        clipboard: [],
      };

      documents.push(document as TDocument);
    }

    return documents;
  }

  async getByIdOrSlug<TDocument extends PHDocument>(
    identifier: string,
    view?: ViewFilter,
    consistencyToken?: ConsistencyToken,
    signal?: AbortSignal,
  ): Promise<TDocument> {
    const documentId = await this.resolveIdOrSlug(
      identifier,
      view,
      consistencyToken,
      signal,
    );
    return this.get<TDocument>(documentId, view, undefined, signal);
  }

  async findByType(
    type: string,
    view?: ViewFilter,
    paging?: PagingOptions,
    consistencyToken?: ConsistencyToken,
    signal?: AbortSignal,
  ): Promise<PagedResults<PHDocument>> {
    if (consistencyToken) {
      await this.waitForConsistency(consistencyToken, undefined, signal);
    }

    if (signal?.aborted) {
      throw new Error("Operation aborted");
    }

    const branch = view?.branch || "main";

    const startIndex = paging?.cursor ? parseInt(paging.cursor) : 0;
    const limit = paging?.limit || 100;

    const rows = await this._db
      .selectFrom("DocumentSnapshot")
      .select("documentId")
      .select((eb) => eb.fn.max("lastUpdatedAt").as("lastUpdatedAt"))
      .where("documentType", "=", type)
      .where("branch", "=", branch)
      .where("isDeleted", "=", false)
      .groupBy("documentId")
      .orderBy("lastUpdatedAt", "desc")
      .orderBy("documentId", "asc")
      .offset(startIndex)
      .limit(limit + 1)
      .execute();

    if (signal?.aborted) {
      throw new Error("Operation aborted");
    }

    const hasMore = rows.length > limit;
    const docsToFetch = rows.slice(0, limit).map((row) => row.documentId);

    // One snapshot query for the page instead of one get per document: a
    // drive listing of eight documents was 1 + 2N queries on the write lane.
    // getMany keeps the page's order and skips a document deleted since the
    // listing, as the per-document get did.
    const documents = await this.getMany<PHDocument>(
      docsToFetch,
      view,
      undefined,
      signal,
    );

    const nextCursor = hasMore ? String(startIndex + limit) : undefined;

    return {
      results: documents,
      options: paging || { cursor: "0", limit: 100 },
      nextCursor,
      next: hasMore
        ? () =>
            this.findByType(
              type,
              view,
              { cursor: nextCursor!, limit },
              consistencyToken,
              signal,
            )
        : undefined,
    };
  }

  async resolveSlug(
    slug: string,
    // TODO: this should only be branch
    view?: ViewFilter,
    consistencyToken?: ConsistencyToken,
    signal?: AbortSignal,
  ): Promise<string | undefined> {
    if (consistencyToken) {
      await this.waitForConsistency(consistencyToken, undefined, signal);
    }

    if (signal?.aborted) {
      throw new Error("Operation aborted");
    }

    const branch = view?.branch || "main";

    const mapping = await this._db
      .selectFrom("SlugMapping")
      .select("documentId")
      .where("slug", "=", slug)
      .where("branch", "=", branch)
      .executeTakeFirst();

    if (!mapping) {
      return undefined;
    }

    if (signal?.aborted) {
      throw new Error("Operation aborted");
    }

    if (view?.scopes && view.scopes.length > 0) {
      const scopeCheck = await this._db
        .selectFrom("DocumentSnapshot")
        .select("scope")
        .where("documentId", "=", mapping.documentId)
        .where("branch", "=", branch)
        .where("scope", "in", view.scopes)
        .where("isDeleted", "=", false)
        .executeTakeFirst();

      if (!scopeCheck) {
        return undefined;
      }
    }

    return mapping.documentId;
  }

  // TODO: fix
  async resolveSlugs(
    slugs: string[],
    // TODO: this should only be branch
    view?: ViewFilter,
    consistencyToken?: ConsistencyToken,
    signal?: AbortSignal,
  ): Promise<string[]> {
    const ids = await Promise.all(
      slugs.map((slug) =>
        this.resolveSlug(slug, view, consistencyToken, signal),
      ),
    );
    return ids.filter((id) => id !== undefined) as string[];
  }

  async resolveIdOrSlug(
    identifier: string,
    // TODO: this should only be branch
    view?: ViewFilter,
    consistencyToken?: ConsistencyToken,
    signal?: AbortSignal,
  ): Promise<string> {
    if (consistencyToken) {
      await this.waitForConsistency(consistencyToken, undefined, signal);
    }

    if (signal?.aborted) {
      throw new Error("Operation aborted");
    }

    const branch = view?.branch || "main";

    // The id branch relaxes with `get`, or resolution throws before it. The slug
    // branch never does: deleting a document removes its SlugMapping rows.
    let idCheckQuery = this._db
      .selectFrom("DocumentSnapshot")
      .select(["documentId", "isDeleted"])
      .where("documentId", "=", identifier)
      .where("branch", "=", branch);

    if (this.deletedDocumentRead === DeletedDocumentRead.NotFound) {
      idCheckQuery = idCheckQuery.where("isDeleted", "=", false);
    }

    const idCheckPromise = idCheckQuery.executeTakeFirst();

    const slugCheckPromise = this._db
      .selectFrom("SlugMapping")
      .select("documentId")
      .where("slug", "=", identifier)
      .where("branch", "=", branch)
      .executeTakeFirst();

    const [idMatch, slugMatch] = await Promise.all([
      idCheckPromise,
      slugCheckPromise,
    ]);

    if (signal?.aborted) {
      throw new Error("Operation aborted");
    }

    const idMatchDocId = idMatch?.documentId;
    const slugMatchDocId = slugMatch?.documentId;

    if (idMatchDocId && slugMatchDocId && idMatchDocId !== slugMatchDocId) {
      // As on the write side: a deleted id gives way to a live slug.
      if (idMatch?.isDeleted) return slugMatchDocId;
      throw new Error(
        `Ambiguous identifier "${identifier}": matches both document ID "${idMatchDocId}" and slug for document ID "${slugMatchDocId}". ` +
          `Please use get() for ID or resolveSlug() + get() for slug to be explicit.`,
      );
    }

    const resolvedDocumentId = idMatchDocId || slugMatchDocId;

    if (!resolvedDocumentId) {
      throw new DocumentNotFoundError(
        identifier,
        `Document not found: ${identifier}`,
      );
    }

    return resolvedDocumentId;
  }

  /** One document from its snapshot rows; `deleted` says what a deleted one reads as. */
  private async readDocument<TDocument extends PHDocument>(
    documentId: string,
    view: ViewFilter | undefined,
    deleted: DeletedDocumentRead,
    consistencyToken: ConsistencyToken | undefined,
    signal: AbortSignal | undefined,
  ): Promise<TDocument> {
    if (consistencyToken) {
      await this.waitForConsistency(consistencyToken, undefined, signal);
    }

    if (signal?.aborted) {
      throw new Error("Operation aborted");
    }

    const branch = view?.branch || "main";

    let scopesToQuery: string[];
    if (view?.scopes && view.scopes.length > 0) {
      scopesToQuery = [...new Set(["header", "document", ...view.scopes])];
    } else {
      scopesToQuery = [];
    }

    let query = this._db
      .selectFrom("DocumentSnapshot")
      .selectAll()
      .where("documentId", "=", documentId)
      .where("branch", "=", branch);

    if (deleted === DeletedDocumentRead.NotFound) {
      query = query.where("isDeleted", "=", false);
    }

    if (scopesToQuery.length > 0) {
      query = query.where("scope", "in", scopesToQuery);
    }

    const snapshots = await query.execute();

    if (snapshots.length === 0) {
      throw new DocumentNotFoundError(
        documentId,
        `Document not found: ${documentId}`,
      );
    }

    if (signal?.aborted) {
      throw new Error("Operation aborted");
    }

    const headerSnapshot = snapshots.find((s) => s.scope === "header");
    if (!headerSnapshot) {
      throw new Error(`Document header not found: ${documentId}`);
    }

    const header = headerSnapshot.content as PHDocumentHeader;

    const revisions = await this.operationStore.getRevisions(
      documentId,
      branch,
      signal,
    );
    header.revision = revisions.revision;
    header.lastModifiedAtUtcIso = revisions.latestTimestamp;

    const state: Record<string, unknown> = {};
    for (const snapshot of snapshots) {
      if (snapshot.scope === "header") {
        continue;
      }

      // snapshot rows written before PHAuthState had a version carry auth: {}
      state[snapshot.scope] =
        snapshot.scope === "auth"
          ? createAuthState(snapshot.content as Partial<PHAuthState>)
          : snapshot.content;
    }
    header.revision = withScopeRevisions(header.revision, state);

    const document: PHDocument = {
      header,
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
      state: state as any,
      operations: emptyOperations(state, header),
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
      initialState: state as any,
      clipboard: [],
    };

    return document as TDocument;
  }

  /**
   * Ids that have at least one stream, asked of the operation store rather than
   * of a table, so the answer holds for any store implementation. A deleted
   * document keeps its stream, so this is the id-is-taken answer, and it does
   * not drift when a snapshot row is missing.
   *
   * Asked on main because that is the branch a create writes: the store this
   * question exists to agree with validates the create against main's head.
   */
  private async idsWithStreams(
    documentIds: string[],
    signal?: AbortSignal,
  ): Promise<Set<string>> {
    const unique = [...new Set(documentIds)];
    const revisions = await Promise.all(
      unique.map((documentId) =>
        this.operationStore.getRevisions(documentId, "main", signal),
      ),
    );

    const taken = new Set<string>();
    for (let i = 0; i < unique.length; i++) {
      if (Object.keys(revisions[i].revision).length > 0) {
        taken.add(unique[i]);
      }
    }
    return taken;
  }

  private async liveIds(documentIds: string[]): Promise<Set<string>> {
    const rows = await this._db
      .selectFrom("DocumentSnapshot")
      .select(["documentId"])
      .where("documentId", "in", documentIds)
      .where("isDeleted", "=", false)
      .distinct()
      .execute();

    return new Set(rows.map((row) => row.documentId));
  }
}
