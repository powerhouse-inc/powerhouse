/**
 * The methods of the deprecated `IReactorClient` facade, and how each one's
 * result is rebuilt from the read or write half it delegates to. A method
 * missing here has no faithful rewrite and stays on the facade.
 */

/**
 * How the facade turns the half's result into its own:
 * - `same`: it returns the half's result unchanged.
 * - `document`: it awaits the write handle's `document()`.
 * - `readable`: it awaits the write handle's `readable` and resolves to void.
 * - `readables`: as `readable`, for every handle of a list.
 * - `batch`: it awaits the batch's `readable` and resolves to `{ jobs }`.
 */
export type ClientResult =
  | "same"
  | "document"
  | "readable"
  | "readables"
  | "batch";

export type ClientMethod = {
  readonly half: "read" | "write";
  readonly result: ClientResult;
  /**
   * The index of the facade's `signal` parameter, when the facade passes it
   * on to the read-back too. A call that passes it is left on the facade.
   */
  readonly signalAt?: number;
};

const read: ClientMethod = { half: "read", result: "same" };
const write: ClientMethod = { half: "write", result: "same" };
const document = (signalAt: number): ClientMethod => ({
  half: "write",
  result: "document",
  signalAt,
});

/** `IReactorClient`'s own methods, as `reactor/src/client/reactor-client.ts` implements them. */
export const CLIENT_METHODS: Readonly<Record<string, ClientMethod>> = {
  getDocumentModelModules: read,
  getDocumentModelModule: read,
  getDocumentModelModuleForDocument: read,
  get: read,
  getMany: read,
  resolveIdOrSlug: read,
  getOperations: read,
  getOutgoingRelationships: read,
  getIncomingRelationships: read,
  getOutgoingRelationshipEdges: read,
  getIncomingRelationshipEdges: read,
  find: read,
  isServed: read,
  getCreateSignaturePolicy: read,
  getCreateProtocolVersions: read,
  newDocument: read,
  getJobStatus: read,
  waitForJob: read,
  subscribe: read,
  isDocumentIdTaken: write,
  evaluateActions: write,
  undoRedoTargets: write,
  undoRedoAvailability: write,
  loadBatch: write,
  create: document(2),
  createEmpty: document(2),
  upgradeDocument: document(3),
  execute: document(3),
  undo: document(3),
  redo: document(3),
  rename: document(3),
  setPreferredEditor: document(3),
  addRelationship: document(5),
  updateRelationship: document(5),
  removeRelationship: document(4),
  deleteDocument: { half: "write", result: "readable" },
  deleteDocuments: { half: "write", result: "readables" },
  executeBatch: { half: "write", result: "batch" },
};

/** The facade's `drives` methods that only read, which `read.drives` answers alike. */
export const DRIVE_READ_METHODS: ReadonlySet<string> = new Set([
  "getNode",
  "listNodes",
]);

export const clientMethod = (name: string): ClientMethod | undefined =>
  Object.hasOwn(CLIENT_METHODS, name) ? CLIENT_METHODS[name] : undefined;
