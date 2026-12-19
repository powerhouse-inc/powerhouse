// Stub host for processors: builds every processor through the project's
// factory list, once per drive, and delivers operations as the reactor does.
// Every drive's processors receive the matching operations of the documents in
// every drive (07-processors/01-how-processors-work.md), each with the
// resultingState the reactor sends. The database is createTestRelationalDb,
// and module.read and the document-indexer and document-view read models
// answer from the drives given to runDrives.
import { driveDocumentModelModule } from "@powerhousedao/shared/document-drive";
import type { IRelationalDb } from "@powerhousedao/shared/processors";
import {
  createTestRelationalDb,
  operationsWithContext,
} from "@powerhousedao/shared/processors/testing";
import type { PHDocument } from "document-model";
import { replay, type Replay } from "./model.js";
import { stubReadClient, unavailable } from "./stub-host.js";

/** The reactor's matchesFilter: only documentId honours "*". */
export function matchesFilter(filter: any, context: any): boolean {
  const allows = (values: string[] | undefined, value: string) =>
    values === undefined || values.length === 0 || values.includes(value);
  const documentIds: string[] | undefined = filter?.documentId;
  return (
    allows(filter?.branch, context.branch) &&
    allows(filter?.documentType, context.documentType) &&
    allows(filter?.scope, context.scope) &&
    (documentIds?.includes("*") || allows(documentIds, context.documentId))
  );
}

/** A drive with the given id that holds each document as a file. */
function drive(id: string, documents: Replay[]): Replay {
  const { actions, reducer, utils } = driveDocumentModelModule;
  const created = utils.createDocument();
  return replay(
    { ...created, header: { ...created.header, id } } as PHDocument,
    reducer as never,
    documents.map(({ document: { header } }, index) =>
      actions.addFile({
        id: header.id,
        name: `File ${index + 1}`,
        documentType: header.documentType,
      }),
    ),
  );
}

/** The read models' methods return promises; a throw becomes a rejection. */
function asyncMethods<T extends Record<string, (...args: any[]) => unknown>>(
  methods: T,
): {
  [K in keyof T]: (
    ...args: Parameters<T[K]>
  ) => Promise<Awaited<ReturnType<T[K]>>>;
} {
  return Object.fromEntries(
    Object.entries(methods).map(([name, method]) => [
      name,
      (...args: unknown[]) => Promise.resolve().then(() => method(...args)),
    ]),
  ) as never;
}

type Edge = { from: string; to: string; type: string };
type FactoryBuilder = (module: any) => unknown;

export function stubProcessorHost(processorApp = "switchboard") {
  const db: IRelationalDb = createTestRelationalDb();
  const stores: IRelationalDb<any>[] = [];
  const createNamespace = db.createNamespace.bind(db);
  db.createNamespace = (async (...args: Parameters<typeof createNamespace>) => {
    const store = await createNamespace(...args);
    stores.push(store);
    return store;
  }) as typeof db.createNamespace;

  // Each drive links its documents with the type "child", as in the reactor.
  const edges: Edge[] = [];
  const documentsById = new Map<string, PHDocument>();
  const documents: PHDocument[] = [];
  const ofType = (types?: string[]) => (edge: Edge) =>
    !types || types.length === 0 || types.includes(edge.type);
  const page = <T>(results: T[]) => ({
    results,
    options: { cursor: "", limit: results.length },
  });
  const relationship = (edge: Edge) => ({
    sourceId: edge.from,
    targetId: edge.to,
    relationshipType: edge.type,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  });

  const documentIndexer = asyncMethods({
    getOutgoing: (id: string, types?: string[]) =>
      page(
        edges
          .filter((e) => e.from === id)
          .filter(ofType(types))
          .map(relationship),
      ),
    getIncoming: (id: string, types?: string[]) =>
      page(
        edges
          .filter((e) => e.to === id)
          .filter(ofType(types))
          .map(relationship),
      ),
    hasRelationship: (from: string, to: string, types?: string[]) =>
      edges.filter(ofType(types)).some((e) => e.from === from && e.to === to),
    findPath: (from: string, to: string, types?: string[]) => {
      const queue: string[][] = [[from]];
      const seen = new Set([from]);
      while (queue.length > 0) {
        const path = queue.shift()!;
        const last = path.at(-1)!;
        if (last === to) return path;
        for (const edge of edges.filter(ofType(types))) {
          if (edge.from === last && !seen.has(edge.to)) {
            seen.add(edge.to);
            queue.push([...path, edge.to]);
          }
        }
      }
      return null;
    },
    findAncestors: (id: string, types?: string[]) => {
      const nodes = new Set([id]);
      const found: Edge[] = [];
      for (let grew = true; grew;) {
        grew = false;
        for (const edge of edges.filter(ofType(types))) {
          if (nodes.has(edge.to) && !nodes.has(edge.from)) {
            nodes.add(edge.from);
            found.push(edge);
            grew = true;
          }
        }
      }
      return { nodes: [...nodes], edges: found };
    },
  });

  function getDocument(id: string) {
    const document = documentsById.get(id);
    if (!document) throw new Error(`Document not found: ${id}`);
    return document;
  }

  const documentView = asyncMethods({
    exists: (ids: string[]) => ids.map((id) => documentsById.has(id)),
    get: getDocument,
    getMany: (ids: string[]) =>
      ids.flatMap((id) =>
        documentsById.has(id) ? [documentsById.get(id)!] : [],
      ),
    getByIdOrSlug: getDocument,
    resolveSlug: (id: string) => (documentsById.has(id) ? id : undefined),
    findByType: (type: string) =>
      page(
        [...documentsById.values()].filter(
          (d) => d.header.documentType === type,
        ),
      ),
  });

  const nodesOf = (driveId: string): any[] =>
    (getDocument(driveId).state as any).global.nodes;
  const related = (
    id: string,
    type: string,
    near: "from" | "to",
    far: "from" | "to",
  ) =>
    Promise.resolve().then(() =>
      page(
        edges
          .filter((e) => e[near] === id && e.type === type)
          .map((e) => getDocument(e[far])),
      ),
    );

  const module = {
    relationalDb: db,
    processorApp,
    config: new Map(),
    read: stubReadClient(documents, {
      drives: {
        getNode: (driveId: string, nodeId: string) =>
          Promise.resolve().then(() => {
            const node = nodesOf(driveId).find((n) => n.id === nodeId);
            if (!node)
              throw new Error(`Node ${nodeId} not found in drive ${driveId}`);
            return node;
          }),
        // undefined lists every node, null the root's, an id a folder's.
        listNodes: (driveId: string, parentFolder?: string | null) =>
          Promise.resolve().then(() =>
            page(
              nodesOf(driveId).filter(
                (n) =>
                  parentFolder === undefined ||
                  (n.parentFolder ?? null) === parentFolder,
              ),
            ),
          ),
      },
      getOutgoingRelationships: (id: string, type: string) =>
        related(id, type, "from", "to"),
      getIncomingRelationships: (id: string, type: string) =>
        related(id, type, "to", "from"),
    }),
    analyticsStore: unavailable("analyticsStore"),
    dispatch: unavailable("dispatch"),
    getReadModel: (name: string) =>
      name === "document-indexer"
        ? documentIndexer
        : name === "document-view"
          ? documentView
          : undefined,
  } as any;

  return {
    module,

    /** Runs the processors of every drive over the documents of every drive. */
    async runDrives(
      factoryBuilders: FactoryBuilder[],
      drives: Record<string, Replay[]>,
    ) {
      const replays: Replay[] = [];
      for (const [driveId, driveDocuments] of Object.entries(drives)) {
        const driveReplay = drive(driveId, driveDocuments);
        documentsById.set(driveId, driveReplay.document);
        documents.push(driveReplay.document);
        for (const { document } of driveDocuments) {
          documentsById.set(document.header.id, document);
          documents.push(document);
          edges.push({ from: driveId, to: document.header.id, type: "child" });
        }
        replays.push(driveReplay, ...driveDocuments);
      }

      const processors: { processor: any; filter: any }[] = [];
      for (const driveId of Object.keys(drives)) {
        for (const builder of factoryBuilders) {
          const factory = (await builder(module)) as (header: any) => any;
          processors.push(
            ...(await factory({
              id: driveId,
              documentType: "powerhouse/document-drive",
            })),
          );
        }
      }

      for (const { document, states } of replays) {
        const operations = operationsWithContext(document).map((entry) => ({
          ...entry,
          context: {
            ...entry.context,
            resultingState: states.get(
              `${entry.context.scope}/${entry.operation.index}`,
            ),
          },
        }));
        for (const { processor, filter } of processors) {
          const matching = operations.filter((entry) =>
            matchesFilter(filter, entry.context),
          );
          if (matching.length > 0) await processor.onOperations(matching);
        }
      }
    },

    /** The rows of a table in every namespace that has it. */
    async rows(table: string): Promise<any[]> {
      const rows: any[] = [];
      for (const store of stores) {
        try {
          rows.push(...(await store.selectFrom(table).selectAll().execute()));
        } catch {
          // This namespace has no such table.
        }
      }
      return rows;
    },

    destroy: () => db.destroy(),
  };
}
