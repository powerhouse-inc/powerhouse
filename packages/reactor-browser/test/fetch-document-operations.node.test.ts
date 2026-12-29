import type { IReactorClient } from "@powerhousedao/reactor";
import type {
  DocumentOperations,
  Operation,
  PHBaseState,
  PHDocument,
} from "@powerhousedao/shared/document-model";
import {
  baseCreateDocument,
  baseLoadFromInput,
  createAction,
  createReducer,
  createZip,
  defaultBaseState,
} from "@powerhousedao/shared/document-model";
import { describe, expect, it, vi } from "vitest";
import {
  extractInitialState,
  fetchDocumentOperations,
  filterDomainOperations,
  splitAtUpgradeBoundaries,
  withoutUndoneOperations,
} from "../src/actions/document.js";

function createFakeOperation(index: number, scope = "global"): Operation {
  return {
    id: `op-${scope}-${index}`,
    index,
    skip: 0,
    hash: `hash-${index}`,
    timestampUtcMs: new Date().toISOString(),
    action: {
      id: `action-${scope}-${index}`,
      type: "INCREMENT",
      input: {},
      scope,
      timestampUtcMs: new Date().toISOString(),
    },
  } as Operation;
}

function createFakeDocument(
  scopes: string[] = ["global", "local"],
): PHDocument {
  const state: Record<string, unknown> = {
    auth: {},
    document: {},
  };
  for (const scope of scopes) {
    state[scope] = {};
  }
  return {
    header: {
      id: "doc-1",
      documentType: "test/counter",
      name: "Test Document",
      sig: { publicKey: {}, nonce: "" },
      createdAtUtcIso: new Date().toISOString(),
      lastModifiedAtUtcIso: new Date().toISOString(),
      slug: "test-document",
      branch: "main",
      revision: {},
    },
    state,
    initialState: state,
    operations: {},
    clipboard: [],
  } as unknown as PHDocument;
}

const COMPOSITE_PREFIX = "c:";

function encodeCompositeCursor(scopeCursors: Record<string, string>): string {
  return COMPOSITE_PREFIX + JSON.stringify(scopeCursors);
}

function decodeCompositeCursor(cursor: string): Record<string, string> {
  return JSON.parse(cursor.slice(COMPOSITE_PREFIX.length)) as Record<
    string,
    string
  >;
}

function createMockReactorClient(
  operationsByScope: Record<string, Operation[]>,
  pageSize = 100,
): Pick<IReactorClient, "getOperations"> {
  return {
    getOperations: vi
      .fn()
      .mockImplementation(
        (
          _docId: string,
          view?: { scopes?: string[] },
          _filter?: unknown,
          paging?: { cursor: string; limit: number },
        ) => {
          const scopes = view?.scopes ?? ["global"];
          const limit = paging?.limit ?? pageSize;

          const scopeCursors: Record<string, string> =
            paging?.cursor && paging.cursor.startsWith(COMPOSITE_PREFIX)
              ? decodeCompositeCursor(paging.cursor)
              : Object.fromEntries(
                  scopes.map((s) => [s, paging?.cursor ?? ""]),
                );

          const results: Operation[] = [];
          const activeCursors: Record<string, string> = {};

          for (const scope of scopes) {
            const allOps = operationsByScope[scope] ?? [];
            const cursorIndex = scopeCursors[scope]
              ? parseInt(scopeCursors[scope], 10)
              : 0;
            const scopeResults = allOps.slice(cursorIndex, cursorIndex + limit);
            results.push(...scopeResults);

            const nextIndex = cursorIndex + limit;
            if (nextIndex < allOps.length) {
              activeCursors[scope] = String(nextIndex);
            }
          }

          results.sort((a, b) => a.index - b.index);

          const nextCursor =
            Object.keys(activeCursors).length > 0
              ? encodeCompositeCursor(activeCursors)
              : undefined;

          return {
            results,
            options: { cursor: paging?.cursor ?? "", limit },
            nextCursor,
          };
        },
      ),
  };
}

describe("fetchDocumentOperations", () => {
  it("fetches all operations in a single page", async () => {
    const ops = Array.from({ length: 3 }, (_, i) => createFakeOperation(i));
    const client = createMockReactorClient({ global: ops, local: [] });
    const doc = createFakeDocument();

    const result = await fetchDocumentOperations(
      client as unknown as IReactorClient,
      doc,
    );

    expect(result.global).toHaveLength(3);
    expect(result.local).toHaveLength(0);
    expect(client.getOperations).toHaveBeenCalledTimes(1);
  });

  it("paginates across multiple pages", async () => {
    const ops = Array.from({ length: 7 }, (_, i) => createFakeOperation(i));
    const client = createMockReactorClient({ global: ops, local: [] });
    const doc = createFakeDocument();

    const result = await fetchDocumentOperations(
      client as unknown as IReactorClient,
      doc,
      3,
    );

    expect(result.global).toHaveLength(7);
    // 3 pages: (3+3+1), all scopes fetched together
    expect(client.getOperations).toHaveBeenCalledTimes(3);
  });

  it("fetches operations for multiple scopes independently", async () => {
    const globalOps = Array.from({ length: 5 }, (_, i) =>
      createFakeOperation(i, "global"),
    );
    const localOps = Array.from({ length: 2 }, (_, i) =>
      createFakeOperation(i, "local"),
    );
    const client = createMockReactorClient({
      global: globalOps,
      local: localOps,
    });
    const doc = createFakeDocument();

    const result = await fetchDocumentOperations(
      client as unknown as IReactorClient,
      doc,
    );

    expect(result.global).toHaveLength(5);
    expect(result.local).toHaveLength(2);
  });

  it("handles scopes with no operations", async () => {
    const client = createMockReactorClient({ global: [], local: [] });
    const doc = createFakeDocument();

    const result = await fetchDocumentOperations(
      client as unknown as IReactorClient,
      doc,
    );

    expect(result.global).toHaveLength(0);
    expect(result.local).toHaveLength(0);
  });

  it("derives scopes from document state keys, including auth", async () => {
    const customOps = Array.from({ length: 2 }, (_, i) =>
      createFakeOperation(i, "custom"),
    );
    const documentOps = Array.from({ length: 1 }, (_, i) =>
      createFakeOperation(i, "document"),
    );
    const authOps = Array.from({ length: 1 }, (_, i) =>
      createFakeOperation(i, "auth"),
    );
    const client = createMockReactorClient({
      global: [],
      local: [],
      custom: customOps,
      document: documentOps,
      auth: authOps,
    });
    const doc = createFakeDocument(["global", "local", "custom"]);

    const result = await fetchDocumentOperations(
      client as unknown as IReactorClient,
      doc,
    );

    expect(result.custom).toHaveLength(2);
    expect(result.document).toHaveLength(1);
    // an exported document carries its policy history
    expect(result.auth).toHaveLength(1);
  });
});

// Minimal counter document model for pipeline tests
type CountState = PHBaseState & {
  global: { count: number };
  local: { name: string };
};

const countReducer = createReducer<CountState>((state, action) => {
  switch (action.type) {
    case "INCREMENT":
      return {
        ...state,
        global: { ...state.global, count: state.global.count + 1 },
      };
    case "SET_NAME":
      return {
        ...state,
        local: {
          ...state.local,
          name: (action.input as { name: string }).name,
        },
      };
    default:
      return state;
  }
});

function createCountDocument() {
  const initialState: CountState = {
    ...defaultBaseState(),
    global: { count: 0 },
    local: { name: "" },
  };
  return baseCreateDocument<CountState>(() => initialState, initialState);
}

describe("export pipeline: fetchDocumentOperations -> createZip -> baseLoadFromInput", () => {
  it("exported document preserves operations and state through full pipeline", async () => {
    // Build a real document with real operations via the count reducer
    let realDoc = createCountDocument();
    realDoc = countReducer(
      realDoc,
      createAction("INCREMENT", {}, undefined, undefined, "global"),
    );
    realDoc = countReducer(
      realDoc,
      createAction("INCREMENT", {}, undefined, undefined, "global"),
    );
    realDoc = countReducer(
      realDoc,
      createAction("INCREMENT", {}, undefined, undefined, "global"),
    );
    expect(realDoc.state.global.count).toBe(3);
    expect(realDoc.operations.global).toHaveLength(3);

    // Simulate reactorClient.get() — returns document with state but operations: {}
    const reactorDoc = { ...realDoc, operations: {} as DocumentOperations };

    // The real operations live in the reactor's operation store (mock client)
    const client = createMockReactorClient({
      global: realDoc.operations.global!,
      local: realDoc.operations.local!,
    });

    // Step 1: fetchDocumentOperations (the fix) — fetches ops via paged API
    const operations = await fetchDocumentOperations(
      client as unknown as IReactorClient,
      reactorDoc,
    );

    // Step 2: enrich document with fetched operations (as exportFile does)
    const documentWithOps = { ...reactorDoc, operations };

    // Step 3: createZip (real production code)
    const buffer = await createZip(documentWithOps);

    // Step 4: baseLoadFromInput (real production code) — reimport the zip
    const imported = await baseLoadFromInput(buffer, countReducer);

    // The full pipeline preserves operations and state
    expect(imported.state.global.count).toBe(3);
    expect(imported.operations.global).toHaveLength(3);
    expect(imported.operations.global![0].action.type).toBe("INCREMENT");
  });

  it("paged fetch with small page size produces valid export", async () => {
    // Create a document with 5 operations to force multiple pages
    let realDoc = createCountDocument();
    for (let i = 0; i < 5; i++) {
      realDoc = countReducer(
        realDoc,
        createAction("INCREMENT", {}, undefined, undefined, "global"),
      );
    }
    expect(realDoc.state.global.count).toBe(5);

    const reactorDoc = { ...realDoc, operations: {} as DocumentOperations };

    // Page size of 2 forces 3 pages (2+2+1)
    const client = createMockReactorClient(
      { global: realDoc.operations.global!, local: realDoc.operations.local! },
      2,
    );

    const operations = await fetchDocumentOperations(
      client as unknown as IReactorClient,
      reactorDoc,
      2,
    );
    const documentWithOps = { ...reactorDoc, operations };

    const buffer = await createZip(documentWithOps);
    const imported = await baseLoadFromInput(buffer, countReducer);

    expect(imported.state.global.count).toBe(5);
    expect(imported.operations.global).toHaveLength(5);
  });
});

function createUpgradeDocumentOperation(
  initialState: CountState,
  index = 1,
): Operation {
  return {
    id: `op-document-${index}`,
    index,
    skip: 0,
    hash: `hash-upgrade-${index}`,
    timestampUtcMs: new Date().toISOString(),
    action: {
      id: `action-document-${index}`,
      type: "UPGRADE_DOCUMENT",
      input: {
        model: "test/counter",
        fromVersion: 0,
        toVersion: 1,
        documentId: "doc-1",
        initialState,
      },
      scope: "document",
      timestampUtcMs: new Date().toISOString(),
    },
  } as Operation;
}

function createCreateDocumentOperation(): Operation {
  return {
    id: "op-document-0",
    index: 0,
    skip: 0,
    hash: "hash-create-0",
    timestampUtcMs: new Date().toISOString(),
    action: {
      id: "action-document-0",
      type: "CREATE_DOCUMENT",
      input: {
        model: "test/counter",
        version: 0,
        documentId: "doc-1",
      },
      scope: "document",
      timestampUtcMs: new Date().toISOString(),
    },
  } as Operation;
}

describe("extractInitialState", () => {
  it("extracts initialState from the UPGRADE_DOCUMENT operation", () => {
    const initialState: CountState = {
      ...defaultBaseState(),
      global: { count: 0 },
      local: { name: "" },
    };
    const ops = [
      createCreateDocumentOperation(),
      createUpgradeDocumentOperation(initialState),
    ];

    const result = extractInitialState(ops);

    expect(result).toEqual(initialState);
  });

  it("falls back to action.input.state if initialState is not present", () => {
    const initialState: CountState = {
      ...defaultBaseState(),
      global: { count: 0 },
      local: { name: "" },
    };
    const upgradeOp = createUpgradeDocumentOperation(initialState);
    const input = upgradeOp.action.input as Record<string, unknown>;
    input.state = input.initialState;
    delete input.initialState;
    const ops = [createCreateDocumentOperation(), upgradeOp];

    const result = extractInitialState(ops);

    expect(result).toEqual(initialState);
  });

  it("throws when no UPGRADE_DOCUMENT operation exists", () => {
    const ops = [createCreateDocumentOperation()];

    expect(() => extractInitialState(ops)).toThrow(
      "No UPGRADE_DOCUMENT operation found",
    );
  });

  it("throws when UPGRADE_DOCUMENT has no initialState", () => {
    const upgradeOp = createUpgradeDocumentOperation(
      {} as unknown as CountState,
    );
    (upgradeOp.action.input as Record<string, unknown>).initialState =
      undefined;
    const ops = [createCreateDocumentOperation(), upgradeOp];

    expect(() => extractInitialState(ops)).toThrow(
      "UPGRADE_DOCUMENT operation has no initialState",
    );
  });

  it("uses the first UPGRADE_DOCUMENT when multiple exist", () => {
    const firstState: CountState = {
      ...defaultBaseState(),
      global: { count: 0 },
      local: { name: "" },
    };
    const secondState: CountState = {
      ...defaultBaseState(),
      global: { count: 99 },
      local: { name: "upgraded" },
    };
    const ops = [
      createCreateDocumentOperation(),
      createUpgradeDocumentOperation(firstState, 1),
      createUpgradeDocumentOperation(secondState, 2),
    ];

    const result = extractInitialState(ops);

    expect(result).toEqual(firstState);
  });
});

describe("filterDomainOperations", () => {
  it("removes document and auth scopes", () => {
    const ops: DocumentOperations = {
      global: [createFakeOperation(0, "global")],
      local: [createFakeOperation(0, "local")],
      document: [createCreateDocumentOperation()],
      auth: [],
    };

    const result = filterDomainOperations(ops);

    expect(result).toHaveProperty("global");
    expect(result).toHaveProperty("local");
    expect(result).not.toHaveProperty("document");
    expect(result).not.toHaveProperty("auth");
  });

  it("keeps the model's own document rows, and none that was refused", () => {
    const row = (index: number, type: string, extra?: Partial<Operation>) => {
      const op = createFakeOperation(index, "document");
      return { ...op, ...extra, action: { ...op.action, type } };
    };
    const added = row(2, "ADD_FOLDER");

    expect(
      filterDomainOperations({
        document: [
          createCreateDocumentOperation(),
          row(1, "ADD_RELATIONSHIP"),
          added,
          row(3, "ADD_FOLDER", { deniedReason: "no grant" }),
        ],
      }),
    ).toEqual({ document: [added] });
  });
});

describe("withoutUndoneOperations", () => {
  function undo(index: number): Operation {
    const op = createFakeOperation(index);
    return { ...op, skip: 1, action: { ...op.action, type: "NOOP" } };
  }

  function keptIndices(baseReducer: number, global: Operation[]) {
    const document = createFakeDocument();
    document.header.protocolVersions = { "base-reducer": baseReducer };
    document.operations = { global };
    return withoutUndoneOperations(document).global.map((op) => op.index);
  }

  it("drops each undo row with the edit it undid", () => {
    const rows = [0, 1, 2].map((i) => createFakeOperation(i));
    expect(
      keptIndices(2, [...rows, undo(3), undo(4), createFakeOperation(5)]),
    ).toEqual([0, 5]);
  });

  it("returns rows the loader already cleared as they are", () => {
    expect(keptIndices(2, [createFakeOperation(0), undo(2)])).toEqual([0, 2]);
  });

  it("returns the rows of the other base-reducers as they are", () => {
    const rows = [createFakeOperation(0), undo(1)];
    expect(keptIndices(1, rows)).toEqual([0, 1]);
    expect(keptIndices(3, rows)).toEqual([0, 1]);
  });
});

describe("splitAtUpgradeBoundaries", () => {
  function midHistoryUpgrade(
    index: number,
    toVersion: number,
    revision?: Record<string, number>,
  ): Operation {
    return {
      id: `op-document-${index}`,
      index,
      skip: 0,
      hash: `hash-upgrade-${index}`,
      timestampUtcMs: new Date(2000 + index, 0, 1).toISOString(),
      action: {
        id: `action-document-${index}`,
        type: "UPGRADE_DOCUMENT",
        input: {
          model: "test/counter",
          fromVersion: toVersion - 1,
          toVersion,
          documentId: "doc-1",
          revision,
        },
        scope: "document",
        timestampUtcMs: new Date(2000 + index, 0, 1).toISOString(),
      },
    } as Operation;
  }

  function stamped(index: number, year: number, scope = "global"): Operation {
    const at = new Date(year, 0, 1).toISOString();
    const op = createFakeOperation(index, scope);
    op.timestampUtcMs = at;
    op.action.timestampUtcMs = at;
    return op;
  }

  it("returns a single segment when the document was never upgraded", () => {
    const ops: DocumentOperations = {
      global: [createFakeOperation(0), createFakeOperation(1)],
      local: [],
      document: [createCreateDocumentOperation()],
      auth: [],
    };

    const segments = splitAtUpgradeBoundaries(ops);

    expect(segments).toHaveLength(1);
    expect(segments[0].upgradeTo).toBeUndefined();
    expect(segments[0].operations.global).toHaveLength(2);
  });

  it("ignores the 0 -> N seed upgrade, which creation already replays", () => {
    const ops: DocumentOperations = {
      global: [createFakeOperation(0)],
      document: [
        createCreateDocumentOperation(),
        createUpgradeDocumentOperation({ count: 0 } as never),
      ],
    };

    const segments = splitAtUpgradeBoundaries(ops);

    expect(segments).toHaveLength(1);
    expect(segments[0].upgradeTo).toBeUndefined();
  });

  it("does not dispatch denied or failed upgrades on import", () => {
    const ops: DocumentOperations = {
      global: [createFakeOperation(0), createFakeOperation(1)],
      document: [
        createCreateDocumentOperation(),
        { ...midHistoryUpgrade(1, 2), deniedReason: "denied" },
        { ...midHistoryUpgrade(2, 2), error: "failed" },
      ],
    };

    expect(splitAtUpgradeBoundaries(ops)).toEqual([
      { operations: { global: ops.global } },
    ]);
  });

  it("splits at a mid-history upgrade using its revision snapshot", () => {
    const ops: DocumentOperations = {
      global: [
        createFakeOperation(0),
        createFakeOperation(1),
        createFakeOperation(2),
      ],
      document: [
        createCreateDocumentOperation(),
        createUpgradeDocumentOperation({ count: 0 } as never),
        midHistoryUpgrade(2, 2, { global: 2 }),
      ],
    };

    const segments = splitAtUpgradeBoundaries(ops);

    expect(segments).toHaveLength(2);
    expect(segments[0].operations.global?.map((o) => o.index)).toEqual([0, 1]);
    expect(segments[0].upgradeTo).toBe(2);
    expect(segments[1].operations.global?.map((o) => o.index)).toEqual([2]);
    expect(segments[1].upgradeTo).toBeUndefined();
  });

  it("replays every domain operation exactly once across the split", () => {
    const ops: DocumentOperations = {
      global: [0, 1, 2, 3, 4].map((i) => createFakeOperation(i)),
      local: [0, 1].map((i) => createFakeOperation(i, "local")),
      document: [
        createCreateDocumentOperation(),
        createUpgradeDocumentOperation({ count: 0 } as never),
        midHistoryUpgrade(2, 2, { global: 2, local: 1 }),
        midHistoryUpgrade(3, 3, { global: 4, local: 2 }),
      ],
    };

    const segments = splitAtUpgradeBoundaries(ops);

    expect(segments.map((s) => s.upgradeTo)).toEqual([2, 3, undefined]);
    expect(segments.flatMap((s) => s.operations.global ?? [])).toHaveLength(5);
    expect(segments.flatMap((s) => s.operations.local ?? [])).toHaveLength(2);
    expect(
      segments.flatMap((s) => (s.operations.global ?? []).map((o) => o.index)),
    ).toEqual([0, 1, 2, 3, 4]);
  });

  // The upgrade is stamped 2003; the boundary excludes that instant.
  it("falls back to timestamp order when the upgrade carries no revision", () => {
    const ops: DocumentOperations = {
      global: [stamped(0, 2001), stamped(1, 2002), stamped(2, 2004)],
      document: [
        createCreateDocumentOperation(),
        createUpgradeDocumentOperation({ count: 0 } as never),
        midHistoryUpgrade(3, 2),
      ],
    };

    const segments = splitAtUpgradeBoundaries(ops);

    expect(segments).toHaveLength(2);
    expect(segments[0].operations.global?.map((o) => o.index)).toEqual([0, 1]);
    expect(segments[1].operations.global?.map((o) => o.index)).toEqual([2]);
  });
});

describe("export pipeline with document-scope operations", () => {
  it("exported document has correct initialState from UPGRADE_DOCUMENT", async () => {
    let realDoc = createCountDocument();
    realDoc = countReducer(
      realDoc,
      createAction("INCREMENT", {}, undefined, undefined, "global"),
    );
    realDoc = countReducer(
      realDoc,
      createAction("INCREMENT", {}, undefined, undefined, "global"),
    );
    realDoc = countReducer(
      realDoc,
      createAction("INCREMENT", {}, undefined, undefined, "global"),
    );
    expect(realDoc.state.global.count).toBe(3);

    const trueInitialState = realDoc.initialState as CountState;

    const documentOps = [
      createCreateDocumentOperation(),
      createUpgradeDocumentOperation(trueInitialState),
    ];

    const reactorDoc = { ...realDoc, operations: {} as DocumentOperations };

    const client = createMockReactorClient({
      global: realDoc.operations.global!,
      local: realDoc.operations.local!,
      document: documentOps,
    });

    const operations = await fetchDocumentOperations(
      client as unknown as IReactorClient,
      reactorDoc,
    );

    const initialState = extractInitialState(operations["document"] ?? []);
    const documentWithOps = { ...reactorDoc, operations, initialState };

    const buffer = await createZip(documentWithOps);
    const imported = await baseLoadFromInput(buffer, countReducer);

    expect(imported.state.global.count).toBe(3);
    expect(imported.operations.global).toHaveLength(3);
    expect(imported.operations.document).toHaveLength(2);
    expect(imported.initialState).toEqual(trueInitialState);
  });

  it("loadFromZip filters document-scope ops before replay but preserves them", async () => {
    const initialState: CountState = {
      ...defaultBaseState(),
      global: { count: 0 },
      local: { name: "" },
    };

    const domainOps = Array.from({ length: 3 }, (_, i) => {
      const op = createFakeOperation(i, "global");
      op.action.type = "INCREMENT";
      return op;
    });

    const documentOps = [
      createCreateDocumentOperation(),
      createUpgradeDocumentOperation(initialState),
    ];

    const allOps: DocumentOperations = {
      global: domainOps,
      document: documentOps,
    };

    const doc: PHDocument = {
      header: {
        id: "doc-1",
        documentType: "test/counter",
        name: "Test",
        sig: { publicKey: {}, nonce: "" },
        createdAtUtcIso: new Date().toISOString(),
        lastModifiedAtUtcIso: new Date().toISOString(),
        slug: "test",
        branch: "main",
        revision: {},
        // Replay reads the protocol version off the header, as baseCreateDocument
        // sets it; without it the import fails instead of replaying.
        protocolVersions: { "base-reducer": 2 },
      },
      state: initialState,
      initialState,
      operations: allOps,
      clipboard: [],
    } as unknown as PHDocument;

    const buffer = await createZip(doc);
    const imported = await baseLoadFromInput(buffer, countReducer);

    expect(imported.state.global.count).toBe(3);
    expect(imported.operations.document).toHaveLength(2);
    expect(imported.operations.global).toHaveLength(3);
  });
});
