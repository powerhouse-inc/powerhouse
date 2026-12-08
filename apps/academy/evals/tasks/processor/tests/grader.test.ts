// Hidden grader: test.sh copies it into the project and runs it with the
// project's Vitest. It builds every Switchboard processor through the factory
// list codegen keeps, feeds each drive's ADD_FILE operations and then the
// reading lists' ADD_BOOK operations, as the reactor delivers them, and reads
// the book_counts table, as 07-processors/06-test-a-processor.md describes.
import { driveDocumentModelModule } from "@powerhousedao/shared/document-drive";
import type { IRelationalDb } from "@powerhousedao/shared/processors";
import {
  createTestRelationalDb,
  operationsWithContext,
} from "@powerhousedao/shared/processors/testing";
import type { Action, PHDocument } from "document-model";
import { afterAll, describe, expect, it } from "vitest";
import { ReadingList } from "../document-models/reading-list/index.js";
import { processorFactoryBuilders } from "../processors/switchboard.js";

type Replay<D extends PHDocument = PHDocument> = {
  document: D;
  /** resultingState by `<scope>/<index>`, as the reactor sends it. */
  states: Map<string, string>;
};

function replay<D extends PHDocument>(
  initial: D,
  reducer: (document: D, action: Action) => D,
  actions: Action[],
): Replay<D> {
  let document = initial;
  const states = new Map<string, string>();
  for (const action of actions) {
    document = reducer(document, action);
    const operation = document.operations[action.scope]!.at(-1)!;
    states.set(
      `${action.scope}/${operation.index}`,
      JSON.stringify({ ...document.state, header: document.header }),
    );
  }
  return { document, states };
}

function readingList(books: { title: string; author: string }[]) {
  const { actions, reducer, utils } = ReadingList;
  return replay(
    utils.createDocument(),
    reducer,
    books.map((book) => actions.addBook(book)),
  );
}

/** A drive with the given id that holds each document as a file. */
function drive(id: string, documents: Replay[]) {
  const { actions, reducer, utils } = driveDocumentModelModule;
  const created = utils.createDocument();
  return replay(
    { ...created, header: { ...created.header, id } },
    reducer,
    documents.map(({ document: { header } }, index) =>
      actions.addFile({
        id: header.id,
        name: `Reading list ${index + 1}`,
        documentType: header.documentType,
      }),
    ),
  );
}

function matches(filter: any, context: any): boolean {
  const allows = (values: string[] | undefined, value: string) =>
    values === undefined ||
    values.length === 0 ||
    values.includes("*") ||
    values.includes(value);
  return (
    allows(filter?.branch, context.branch) &&
    allows(filter?.documentType, context.documentType) &&
    allows(filter?.scope, context.scope) &&
    allows(filter?.documentId, context.documentId)
  );
}

const db: IRelationalDb = createTestRelationalDb();
const stores: IRelationalDb<any>[] = [];
const createNamespace = db.createNamespace.bind(db);
db.createNamespace = (async (...args: Parameters<typeof createNamespace>) => {
  const store = await createNamespace(...args);
  stores.push(store);
  return store;
}) as typeof db.createNamespace;

// The two read models the docs point processors at, as the reactor serves
// them: each drive links its documents with the type "child".
type Edge = { from: string; to: string; type: string };
const edges: Edge[] = [];
const documentsById = new Map<string, PHDocument>();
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
      [...documentsById.values()].filter((d) => d.header.documentType === type),
    ),
});

const module = {
  relationalDb: db,
  processorApp: "switchboard",
  config: new Map(),
  analyticsStore: undefined,
  dispatch: undefined,
  getReadModel: (name: string) =>
    name === "document-indexer"
      ? documentIndexer
      : name === "document-view"
        ? documentView
        : undefined,
} as any;

async function runDrive(driveId: string, documents: Replay[]) {
  for (const { document } of documents) {
    documentsById.set(document.header.id, document);
    edges.push({ from: driveId, to: document.header.id, type: "child" });
  }
  for (const builder of processorFactoryBuilders) {
    const factory = await builder(module);
    const entries = await factory({
      id: driveId,
      documentType: "powerhouse/document-drive",
    } as any);
    for (const { processor, filter } of entries) {
      for (const { document, states } of [
        drive(driveId, documents),
        ...documents,
      ]) {
        const operations = operationsWithContext(document)
          .map((entry) => ({
            ...entry,
            context: {
              ...entry.context,
              resultingState: states.get(
                `${entry.context.scope}/${entry.operation.index}`,
              ),
            },
          }))
          .filter((entry) => matches(filter, entry.context));
        if (operations.length > 0) await processor.onOperations(operations);
      }
    }
  }
}

async function bookCounts(): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const store of stores) {
    let rows: any[];
    try {
      rows = await store.selectFrom("book_counts").selectAll().execute();
    } catch {
      continue;
    }
    for (const row of rows) counts[String(row.drive_id)] = Number(row.books);
  }
  return counts;
}

afterAll(async () => {
  await db.destroy();
});

describe("the book counts processor", () => {
  it("counts the books added in each drive", async () => {
    await runDrive("drive-1", [
      readingList([
        { title: "Dune", author: "Frank Herbert" },
        { title: "Emma", author: "Jane Austen" },
      ]),
      readingList([{ title: "Ulysses", author: "James Joyce" }]),
    ]);
    await runDrive("drive-2", [
      readingList([{ title: "Beloved", author: "Toni Morrison" }]),
    ]);

    expect(await bookCounts()).toEqual({ "drive-1": 3, "drive-2": 1 });
  });
});
