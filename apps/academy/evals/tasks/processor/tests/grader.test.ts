// Hidden grader: test.sh copies it into the project and runs it with the
// project's Vitest. It builds every Switchboard processor through the factory
// list codegen keeps, once per drive, and feeds the drives' ADD_FILE operations
// and then the reading lists' ADD_BOOK operations, as the reactor delivers
// them: every drive's processors receive the matching operations of the
// documents in every drive (07-processors/01-how-processors-work.md). It then
// reads the book_counts table, as 07-processors/06-test-a-processor.md
// describes.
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

/** The reactor's matchesFilter: only documentId honours "*". */
function matches(filter: any, context: any): boolean {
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

/** Runs the processors of every drive over the documents of every drive. */
async function runDrives(drives: Record<string, Replay[]>) {
  const replays: Replay[] = [];
  for (const [driveId, documents] of Object.entries(drives)) {
    const driveReplay = drive(driveId, documents);
    documentsById.set(driveId, driveReplay.document);
    for (const { document } of documents) {
      documentsById.set(document.header.id, document);
      edges.push({ from: driveId, to: document.header.id, type: "child" });
    }
    replays.push(driveReplay, ...documents);
  }

  const processors: { processor: any; filter: any }[] = [];
  for (const driveId of Object.keys(drives)) {
    for (const builder of processorFactoryBuilders) {
      const factory = await builder(module);
      processors.push(
        ...(await factory({
          id: driveId,
          documentType: "powerhouse/document-drive",
        } as any)),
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
        matches(filter, entry.context),
      );
      if (matching.length > 0) await processor.onOperations(matching);
    }
  }
}

/** Each drive's book counts, from every namespace that has a row for it. */
async function bookCounts(): Promise<Record<string, number[]>> {
  const counts: Record<string, Set<number>> = {};
  for (const store of stores) {
    let rows: any[];
    try {
      rows = await store.selectFrom("book_counts").selectAll().execute();
    } catch {
      continue;
    }
    for (const row of rows)
      (counts[String(row.drive_id)] ??= new Set()).add(Number(row.books));
  }
  return Object.fromEntries(
    Object.entries(counts).map(([driveId, values]) => [driveId, [...values]]),
  );
}

afterAll(async () => {
  await db.destroy();
});

describe("the book counts processor", () => {
  // A namespace may hold rows for every drive, as long as each row is right.
  it("counts the books added in each drive", async () => {
    await runDrives({
      "drive-1": [
        readingList([
          { title: "Dune", author: "Frank Herbert" },
          { title: "Emma", author: "Jane Austen" },
        ]),
        readingList([{ title: "Ulysses", author: "James Joyce" }]),
      ],
      "drive-2": [readingList([{ title: "Beloved", author: "Toni Morrison" }])],
    });

    expect(await bookCounts()).toEqual({ "drive-1": [3], "drive-2": [1] });
  });
});
