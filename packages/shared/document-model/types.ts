import type { Draft } from "mutative";
import type { ProcessorFactoryBuilder } from "processors";
import type { FC, ReactNode } from "react";
import type { z } from "zod";
import type { ZodRawShape } from "zod";
import type { ActionSigningTarget } from "./action-signature.js";
import type { Action } from "./actions.js";
import type { BaseReducerVersion } from "./base-reducer-protocol.js";
// By package path, so the declaration stays in its own file in dist.
import type { DocumentDispatch } from "@powerhousedao/shared/document-model/dispatch";
export type {
  DispatchOutcome,
  DocumentDispatch,
  RejectedAction,
} from "@powerhousedao/shared/document-model/dispatch";
import type { PHDocument } from "./documents.js";
import type { Operation } from "./operations.js";
import type {
  ConfigEntrySchema,
  ConfigEntryTypeSchema,
  ManifestSchema,
  PieceModuleSchema,
  PowerhouseModuleSchema,
  PublisherSchema,
} from "./schemas.js";
import type {
  ActionSigner,
  AppActionSigner,
  Signature,
  UserActionSigner,
} from "./signatures.js";
import type { PHBaseState } from "./state.js";
import type { UpgradeManifest } from "./upgrades.js";
export type State = {
  examples: CodeExample[];
  initialValue: string;
  schema: string;
};

export type ScopeState = {
  global: State;
  local: State;
};

export type Author = {
  name: string;
  website: string | null;
};

export type OperationErrorSpecification = {
  code: string | null;
  description: string | null;
  id: ID;
  name: string | null;
  template: string | null;
};

export type CodeExample = {
  id: ID;
  value: string;
};

export type OperationSpecification = {
  description: string | null;
  errors: OperationErrorSpecification[];
  examples: CodeExample[];
  id: ID;
  name: string | null;
  reducer: string | null;
  schema: string | null;
  template: string | null;
  scope: string;
};

export type ModuleSpecification = {
  description: string | null;
  id: ID;
  name: string;
  operations: OperationSpecification[];
};

export type DocumentSpecification = {
  changeLog: string[];
  modules: ModuleSpecification[];
  state: ScopeState;
  version: number;
};

export type DocumentModelGlobalState = {
  author: Author;
  description: string;
  extension: string;
  id: string;
  name: string;
  specifications: DocumentSpecification[];
};

export type DocumentModelLocalState = {};

export type DocumentModelPHState = PHBaseState & {
  global: DocumentModelGlobalState;
  local: DocumentModelLocalState;
};

export type Maybe<T> = T | null;
export type InputMaybe<T> = T | null | undefined;
export type Exact<T extends Record<string, unknown>> = {
  [K in keyof T]: T[K];
};
export type MakeOptional<T, K extends keyof T> = Omit<T, K> & {
  [SubKey in K]?: Maybe<T[SubKey]>;
};
export type MakeMaybe<T, K extends keyof T> = Omit<T, K> & {
  [SubKey in K]: Maybe<T[SubKey]>;
};
export type MakeEmpty<T extends Record<string, unknown>, K extends keyof T> = {
  [_ in K]?: never;
};
export type Incremental<T> =
  | T
  | {
      [P in keyof T]?: P extends " $fragmentName" | "__typename" ? T[P] : never;
    };
/** All built-in and custom scalars, mapped to their actual values */
export type Scalars = {
  ID: { input: string; output: string };
  String: { input: string; output: string };
  Boolean: { input: boolean; output: boolean };
  Int: { input: number; output: number };
  Float: { input: number; output: number };
  Address: {
    input: `${string}:0x${string}`;
    output: `${string}:0x${string}`;
  };
  AttachmentRef: {
    input: `attachment://v${number}:${string}`;
    output: `attachment://v${number}:${string}`;
  };
  DateTime: { input: string; output: string };
  Unknown: { input: unknown; output: unknown };
};

export type ID = string;

export type OperationsByScope = Partial<Record<string, Operation[]>>;

export type SkipHeaderOperationIndex = Partial<Pick<OperationIndex, "index">> &
  Pick<OperationIndex, "skip">;
export type UndoRedoAction = SchemaRedoAction | SchemaUndoAction;

export type IAction = {
  type: Scalars["String"]["output"];
};

export type IDocument = {
  created: Scalars["DateTime"]["output"];
  documentType: Scalars["String"]["output"];
  lastModified: Scalars["DateTime"]["output"];
  name: Scalars["String"]["output"];
  operations: Array<IOperation>;
  revision: Scalars["Int"]["output"];
};

export type IOperation = {
  hash: Scalars["String"]["output"];
  index: Scalars["Int"]["output"];
  timestampUtcMs: Scalars["DateTime"]["output"];
  type: Scalars["String"]["output"];
};

export type MutationRedoArgs = {
  input: SchemaRedoAction;
};

export type MutationSetNameArgs = {
  input: SchemaSetNameAction;
};

export type MutationUndoArgs = {
  input: SchemaUndoAction;
};

export type Query = {
  __typename?: "Query";
  document: Maybe<IDocument>;
};

export type Redo = "REDO";

export type RedoActionInput = { count: Scalars["Int"]["input"] };

export type SchemaRedoAction = {
  id: Scalars["String"]["output"];
  timestampUtcMs: Scalars["DateTime"]["output"];
  input: RedoActionInput;
  type: Redo;
  scope: string;
};

export type Set_Name = "SET_NAME";

export type SetNameActionInput = { name: Scalars["String"]["input"] };

export type SchemaSetNameAction = {
  id: Scalars["String"]["output"];
  timestampUtcMs: Scalars["DateTime"]["output"];
  input: SetNameActionInput;
  type: Set_Name;
  scope: "global";
};

export type SetNameOperation = IOperation & {
  __typename?: "SetNameOperation";
  hash: Scalars["String"]["output"];
  index: Scalars["Int"]["output"];
  input: Scalars["String"]["output"];
  timestamp: Scalars["DateTime"]["output"];
  type: Scalars["String"]["output"];
};

export type Set_Slug = "SET_SLUG";

export type SetSlugActionInput = {
  slug: Scalars["String"]["input"];
};

export type SchemaSetSlugAction = {
  id: Scalars["String"]["output"];
  timestampUtcMs: Scalars["DateTime"]["output"];
  input: SetSlugActionInput;
  type: Set_Slug;
  scope: "header";
};

export type Set_PreferredEditor = "SET_PREFERRED_EDITOR";

export type SetPreferredEditorActionInput = {
  preferredEditor: Scalars["String"]["input"] | null;
};

export type SchemaSetPreferredEditorAction = {
  id: Scalars["String"]["output"];
  timestampUtcMs: Scalars["DateTime"]["output"];
  input: SetPreferredEditorActionInput;
  type: Set_PreferredEditor;
  scope: "header";
};

export type SetPreferredEditorOperation = IOperation & {
  __typename?: "SetPreferredEditorOperation";
  hash: Scalars["String"]["output"];
  index: Scalars["Int"]["output"];
  input: SetPreferredEditorActionInput;
  timestamp: Scalars["DateTime"]["output"];
  type: Scalars["String"]["output"];
};

export type Undo = "UNDO";

export type UndoActionInput = { count: Scalars["Int"]["input"] };

export type SchemaUndoAction = {
  id: Scalars["String"]["output"];
  timestampUtcMs: Scalars["DateTime"]["output"];
  input: UndoActionInput;
  type: Undo;
  scope: string;
};

export type SchemaNOOPAction = {
  id: Scalars["String"]["output"];
  input: Scalars["Unknown"]["input"];
  scope: string;
  timestampUtcMs: Scalars["DateTime"]["output"];
  type: "NOOP";
};

export type RedoAction = Action & {
  type: "REDO";
  input: SchemaRedoAction["input"];
};
export type SetNameAction = Action & {
  type: "SET_NAME";
  input: SchemaSetNameAction["input"];
};
export type SetSlugAction = Action & {
  type: "SET_SLUG";
  input: SchemaSetSlugAction["input"];
};
export type SetPreferredEditorAction = Action & {
  type: "SET_PREFERRED_EDITOR";
  input: SchemaSetPreferredEditorAction["input"];
};
export type UndoAction = Action & {
  type: "UNDO";
  input: SchemaUndoAction["input"];
};
export type NOOPAction = Action & {
  type: "NOOP";
  input: SchemaNOOPAction["input"];
};

export type RetractActionInput = { target: string };

/** Retracts the action named by `target` in the same document, scope and branch. */
export type RetractAction = Action & {
  type: "RETRACT";
  input: RetractActionInput;
};

export type CreateDocumentActionInput = {
  model: string; // e.g., 'ph/todo'
  version: 0;
  documentId: string; // equals signature when signed; UUID when unsigned
  signing?: {
    signature: string;
    publicKey: JsonWebKey;
    nonce: string;
    createdAtUtcIso: string;
    documentType: string;
  };
  // Optional mutable header fields
  slug?: string;
  name?: string;
  branch?: string;
  meta?: Record<string, unknown>;
  protocolVersions?: { [key: string]: number };
};

export type UpgradeDocumentActionInput = {
  model: string;
  fromVersion: number; // 0 for first upgrade
  toVersion: number; // current model version
  documentId: string;
  initialState?: object; // optional; defaults to model.defaultState()
  /**
   * Per-scope next-operation-index snapshot at the moment the upgrade executes.
   * Absent on legacy operations; loaders fall back to timestamp ordering when missing.
   * Stamped CLIENT-SIDE at action creation (before signing), NEVER at execution.
   */
  revision?: Record<string, number>;
};

export type DeleteDocumentActionInput = {
  documentId: string;
  propagate?: "none" | "cascade"; // Deletion propagation mode
  // Keeps the slug on the deleted document, so it resolves to a deletion
  // someone decided on. Without it the slug is free for the next claimant.
  keepSlug?: boolean;
};

export type PurgeDocumentActionInput = {
  documentId: string;
  documentType: string;
  /** The same instant as the action's timestampUtcMs. */
  purgedAtUtcIso: string;
  requestId: string;
};

export type AddRelationshipActionInput = {
  sourceId: string;
  targetId: string;
  relationshipType: string;
  metadata?: Record<string, unknown>;
};

export type RemoveRelationshipActionInput = {
  sourceId: string;
  targetId: string;
  relationshipType: string;
};

export type UpdateRelationshipActionInput = {
  sourceId: string;
  targetId: string;
  relationshipType: string;
  metadata: Record<string, unknown> | null;
};

export type CreateDocumentAction = Action & {
  type: "CREATE_DOCUMENT";
  input: CreateDocumentActionInput;
};

export type UpgradeDocumentAction = Action & {
  type: "UPGRADE_DOCUMENT";
  input: UpgradeDocumentActionInput;
};

export type DeleteDocumentAction = Action & {
  type: "DELETE_DOCUMENT";
  input: DeleteDocumentActionInput;
};

/** Reserved document-scope marker; a purged document's only operation. */
export type PurgeDocumentAction = Action & {
  type: "PURGE_DOCUMENT";
  scope: "document";
  input: PurgeDocumentActionInput;
};

export type AddRelationshipAction = Action & {
  type: "ADD_RELATIONSHIP";
  input: AddRelationshipActionInput;
};

export type RemoveRelationshipAction = Action & {
  type: "REMOVE_RELATIONSHIP";
  input: RemoveRelationshipActionInput;
};

export type UpdateRelationshipAction = Action & {
  type: "UPDATE_RELATIONSHIP";
  input: UpdateRelationshipActionInput;
};

export type DocumentAction =
  | RedoAction
  | SetNameAction
  | SetPreferredEditorAction
  | SetSlugAction
  | UndoAction
  | NOOPAction;

export interface ISignal<TType extends string, TInput> {
  type: TType;
  input: TInput;
}

export type ISignalResult<TTYpe, TInput, TResult> = {
  signal: { type: TTYpe; input: TInput };
  result: TResult;
};

export type CreateChildDocumentInput = {
  id: string;
  documentType: string;
};

export type CreateChildDocumentSignal = ISignal<
  "CREATE_CHILD_DOCUMENT",
  CreateChildDocumentInput
>;

export type DeleteChildDocumentInput = {
  id: string;
};

export type DeleteChildDocumentSignal = ISignal<
  "DELETE_CHILD_DOCUMENT",
  DeleteChildDocumentInput
>;

export type CopyChildDocumentInput = {
  id: string;
  newId: string;
};

export type CopyChildDocumentSignal = ISignal<
  "COPY_CHILD_DOCUMENT",
  CopyChildDocumentInput
>;

export type Signal =
  | CreateChildDocumentSignal
  | CopyChildDocumentSignal
  | DeleteChildDocumentSignal;

export type SignalDispatch = (signal: Signal) => void;

export type SignalResult =
  | ISignalResult<
      CreateChildDocumentSignal["type"],
      CreateChildDocumentSignal["input"],
      PHDocument
    >
  | ISignalResult<
      CopyChildDocumentSignal["type"],
      CopyChildDocumentSignal["input"],
      boolean
    >
  | ISignalResult<
      DeleteChildDocumentSignal["type"],
      DeleteChildDocumentSignal["input"],
      PHDocument
    >;

export type SignalResults = {
  CREATE_CHILD_DOCUMENT: PHDocument;
  COPY_CHILD_DOCUMENT: PHDocument;
  DELETE_CHILD_DOCUMENT: boolean;
};

export type SignalType<T extends Signal> = T["type"];

export type FileInput = string | number[] | Uint8Array | ArrayBuffer | Blob;

export type ReducerOptions = {
  /** The number of operations to skip before this new action is applied. This overrides the skip count in the operation. */
  skip?: number;

  /** When true the skip count is ignored and the action is applied regardless of the skip count */
  ignoreSkipOperations?: boolean;

  /** if true reuses the provided action resulting state instead of replaying it */
  reuseOperationResultingState?: boolean;

  /** if true checks the hashes of the operations */
  checkHashes?: boolean;

  /** Options for performing a replay. */
  replayOptions?: {
    /** The previously created operation to verify against. */
    operation: Operation;
  };

  /** Optional parser for the operation resulting state, uses JSON.parse by default */
  operationResultingStateParser?: <TState>(
    state: string | null | undefined,
  ) => TState;

  /**
   * When true (default), the reducer will prune operations (garbage collect) when processing a skip.
   * When false, it will recompute state for the skip but preserve the existing operations history.
   */
  pruneOnSkip?: boolean;

  /** The branch being operated on. Defaults to "main". */
  branch?: string;

  /**
   * Protocol version controlling undo/redo behavior.
   * - Version 1 (default): Legacy behavior with index reuse
   * - Version 2: Reactor behavior with monotonic indices
   */
  protocolVersion?: BaseReducerVersion;

  /**
   * When true, skip index contiguity validation during replay.
   * Used for V2 state rebuild where gapped indices are expected.
   */
  skipIndexValidation?: boolean;

  /**
   * Base-reducer 3: the action ids in the scope that a stored RETRACT names.
   * Computed from the document's operations when absent.
   */
  targeted?: ReadonlySet<string>;

  /**
   * Base-reducer 3: derives a scope from every row, each with its own model
   * version's reducer and the upgrades applied at their boundaries. Without
   * it, every row takes the reducer this one wraps.
   */
  deriveScope?: DeriveScope;
};

/**
 * Derives `scope` from every row of `operations`, returning `document` with
 * that scope's state replaced and the ids whose action applied.
 */
export type DeriveScope = <TState extends PHBaseState>(
  document: PHDocument<TState>,
  operations: readonly Operation[],
  scope: string,
  onThrow?: (operation: Operation, error: unknown) => void,
) => { document: PHDocument<TState>; applied: ReadonlySet<string> };

/**
 * A pure function that takes an action and the previous state
 * of the document and returns the new state.
 */
export type Reducer<TState extends PHBaseState = PHBaseState> = (
  document: PHDocument<TState>,
  action: Action,
  dispatch?: SignalDispatch,
  options?: ReducerOptions,
) => PHDocument<TState>;

export type StateReducer<TState extends PHBaseState = PHBaseState> = (
  state: Draft<TState>,
  action: Action,
  dispatch?: SignalDispatch,
) => TState | undefined;

export type MappedOperation = {
  ignore: boolean;
  operation: Operation;
};

export type DocumentOperationsIgnoreMap = Record<string, MappedOperation[]>;

export type ActionSignatureContext = {
  documentId: string;
  signer: ActionSigner;
  action: Action;
  previousStateHash: string;
};

export type ActionSigningHandler = (message: Uint8Array) => Promise<Uint8Array>;

export type ActionVerificationHandler = (
  publicKey: string,
  signature: Uint8Array,
  data: Uint8Array,
) => Promise<boolean>;

/**
 * Handler for verifying operation signatures.
 *
 * @param operation - The operation to verify
 * @param publicKey - The public key to verify against (from signer.app.key)
 * @returns Promise that resolves to true if signature is valid, false otherwise
 */
export type SignatureVerificationHandler = (
  operation: Operation,
  publicKey: string,
) => Promise<boolean>;

export type ENSInfo = {
  name?: string;
  avatarUrl?: string;
};

export type User = {
  address: `0x${string}`;
  networkId: string; // CAIP-2
  chainId: number; // CAIP-10
  ens?: ENSInfo;
};

export type PartialRecord<K extends keyof any, T> = {
  [P in K]?: T;
};

export type RevisionsFilter = PartialRecord<string, number>;

export type GetDocumentOptions = ReducerOptions & {
  revisions?: RevisionsFilter;
  checkHashes?: boolean;
};

export type ActionErrorCallback = (error: unknown) => void;

export type EditorDispatch = (
  action: Action,
  onErrorCallback?: ActionErrorCallback,
) => void;

type EditorBaseProps = {
  children?: ReactNode;
  className?: string;
};

/** `DocumentDispatch` written as a method, whose parameters TypeScript compares
 * both ways: the dispatch of every document model fits it. */
type PlainDocumentDispatch = {
  dispatch(...args: Parameters<DocumentDispatch>): void;
}["dispatch"];

/** `EditorProps<MyDocument, MyAction>`: the document and dispatch a host passes
 * an editor. Bare `EditorProps` leaves them optional, as before. Without an
 * action type, `dispatch` takes any action. */
export type EditorProps<
  TDocument extends PHDocument = never,
  TAction extends Action = Action,
> = [TDocument] extends [never]
  ? EditorBaseProps & {
      document?: PHDocument;
      dispatch?: PlainDocumentDispatch;
    }
  : EditorBaseProps & {
      document: TDocument;
      dispatch: [Action] extends [TAction]
        ? PlainDocumentDispatch
        : DocumentDispatch<TAction>;
    };

export type SubgraphModule = {
  id: string;
  name: string;
  gql: string;
  endpoint: string;
};

/** What hosts pass an editor besides `document` and `dispatch`. */
export type HostedEditorProps = {
  documentId?: string;
  context?: { readMode?: boolean; selectedTimelineRevision?: number };
  displayToolbar?: boolean;
};

/**
 * What a drive app shows on its drive in Connect's home page and sidebar, for
 * the person looking: a number, or only a mark that something is new.
 */
export type DriveBadge = {
  /** How many things wait for this person, such as mentions. 0 shows no number. */
  count?: number;
  /** Something is new: marks the drive when there is no number to show. */
  unread?: boolean;
  /** What the badge means, read out with the drive's name, e.g. "3 mentions". */
  label?: string;
};

/** A drive app's {@link EditorModule.useDriveBadge}. */
export type UseDriveBadge = (
  drive: PHDocument,
) => DriveBadge | null | undefined;

/** Hosts render `Component` with `document` and `dispatch`. */
export type EditorModule<
  TDocument extends PHDocument = any,
  TAction extends Action = any,
  TProps = HostedEditorProps,
> = {
  Component: FC<EditorProps<TDocument, TAction> & TProps>;
  documentTypes: string[];
  config: {
    id: string;
    name: string;
  };
  /**
   * For drive apps: a React hook Connect calls for each drive that opens in
   * this app while the drive's home tile or sidebar icon shows, to put a
   * badge on it. It may fetch or poll; return null for no badge. If it
   * throws, the drive shows no badge.
   */
  useDriveBadge?: UseDriveBadge;
};

export type ValidationError = { message: string; details: object };

export type SkipHeaderOperations = Partial<Record<string, number>>;

export type ReplayDocumentOptions = {
  // if false then reuses the hash from the operations
  // and only checks the final hash of each scope
  checkHashes?: boolean;
  // if true then looks for the latest operation with
  // a resulting state and uses it as a starting point
  reuseOperationResultingState?: boolean;
  // Optional parser for the operation resulting state, uses JSON.parse by default
  operationResultingStateParser?: <TState>(state: string) => TState;
  // When true, skip index contiguity validation during replay.
  // Used for V2 state rebuild where gapped indices are expected.
  skipIndexValidation?: boolean;
  /** The base-reducer version to replay under when the header names one this build does not know. */
  protocolVersion?: BaseReducerVersion;
};

export type OperationIndex = {
  index: number;
  skip: number;
  id?: string;
  timestampUtcMs?: string;
};

/**
 * Parameters used in a document signature.
 */
export type SigningParameters = {
  documentType: string;
  createdAtUtcIso: string;

  /**
   * The nonce can act as both a salt and a typical nonce.
   */
  nonce: string;
};

/**
 * Describes a signer that can sign both document headers and actions.
 */
export interface ISigner {
  /** The user associated with the signer */
  user?: UserActionSigner;

  /** The app associated with the signer */
  app?: AppActionSigner;

  /** The corresponding public key */
  publicKey: CryptoKey;

  /**
   * Signs raw data (used for document header signing).
   *
   * @param data - The data to sign.
   * @returns The signature of the data.
   */
  sign: (data: Uint8Array) => Promise<Uint8Array>;

  /**
   * Verifies a signature.
   *
   * @param data - The data to verify.
   * @param signature - The signature to verify.
   */
  verify: (data: Uint8Array, signature: Uint8Array) => Promise<void>;

  /**
   * Signs an action for the log it is written to.
   *
   * @param action - The action to sign.
   * @param target - The document and branch whose log stores the action.
   * @param abortSignal - Optional abort signal to cancel the signing.
   * @returns The signature tuple.
   */
  signAction: (
    action: Action,
    target: ActionSigningTarget,
    abortSignal?: AbortSignal,
  ) => Promise<Signature>;
}

export type IsStateOfType<TState> = (state: unknown) => state is TState;

export type AssertIsStateOfType<TState> = (
  state: unknown,
) => asserts state is TState;

export type IsDocumentOfType<TState extends PHBaseState> = (
  document: unknown,
) => document is PHDocument<TState>;
export type AssertIsDocumentOfType<TState extends PHBaseState> = (
  document: unknown,
) => asserts document is PHDocument<TState>;

export type PartialState<TState> = TState | Partial<TState>;

export type CreateState<TState extends PHBaseState = PHBaseState> = (
  state?: PartialState<TState>,
) => TState;

export type SaveToFileHandle = (
  document: PHDocument,
  input: FileSystemFileHandle,
) => void | Promise<void>;

export type SaveToFile = (
  document: PHDocument,
  path: string,
  name?: string,
) => string | Promise<string>;

export type LoadFromInput<TState extends PHBaseState = PHBaseState> = (
  input: FileInput,
) => PHDocument<TState> | Promise<PHDocument<TState>>;

export type LoadFromFile<TState extends PHBaseState = PHBaseState> = (
  path: string,
) => PHDocument<TState> | Promise<PHDocument<TState>>;

export type CreateDocument<TState extends PHBaseState = PHBaseState> = (
  initialState?: Partial<TState>,
  createState?: CreateState<TState>,
) => PHDocument<TState>;

export type MinimalBackupData = {
  documentId: string;
  documentType: string;
  branch: string;
  state: PHBaseState;
  name: string;
  protocolVersions?: { [key: string]: number };
};

export type DocumentModelUtils<TState extends PHBaseState = PHBaseState> = {
  fileExtension: string;
  createState: CreateState<TState>;
  createDocument: CreateDocument<TState>;
  loadFromInput: LoadFromInput<TState>;
  saveToFileHandle: SaveToFileHandle;
  isStateOfType: IsStateOfType<TState>;
  assertIsStateOfType: AssertIsStateOfType<TState>;
  isDocumentOfType: IsDocumentOfType<TState>;
  assertIsDocumentOfType: AssertIsDocumentOfType<TState>;
};

export type Actions = Record<string, (...args: any[]) => Action>;
/** MCP-compatible annotation hints; structural, no MCP SDK dependency. */
export type PhAiToolAnnotations = {
  title?: string;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
};

/** An image the user attached to the chat, under the handle the model knows it by. */
export type PhAiChatImage = {
  handle: string;
  /** `data:<mediaType>;base64,...` */
  dataUrl: string;
  mediaType: string;
  name?: string;
};

/** What the assistant passes a tool next to its arguments. */
export type PhAiToolContext = {
  /** Aborted when the user stops the turn. */
  signal?: AbortSignal;
  /** The images attached to this chat so far. */
  chatImages?: readonly PhAiChatImage[];
};

/**
 * Provider-agnostic tool descriptor a package can offer to the in-browser
 * AI assistant (see `DocumentModelLib.aiTools`).
 *
 * Structurally compatible with the MCP tool records produced by
 * `toMcpTool`: the callback parameter is `never` so any
 * per-tool-args function type is assignable, and the result is `unknown`
 * because the envelope shape (MCP `CallToolResult`) is unwrapped at the
 * adapter boundary. An MCP `image` content block in that envelope reaches the
 * model as an image.
 */
export type PhAiToolDescriptor = {
  name: string;
  description?: string;
  inputSchema: ZodRawShape;
  annotations?: PhAiToolAnnotations;
  callback: (args: never, context?: PhAiToolContext) => Promise<unknown>;
};

export type DocumentModelModule<TState extends PHBaseState = PHBaseState> = {
  /** optional version field, should be made required */
  version?: number;
  reducer: Reducer<TState>;
  actions: Actions;
  utils: DocumentModelUtils<TState>;
  documentModel: DocumentModelPHState;
};

export type DocumentModelLib<TState extends PHBaseState = PHBaseState> = {
  manifest: Manifest;
  documentModels: readonly DocumentModelModule<TState>[];
  editors: readonly EditorModule[];
  subgraphs?: readonly SubgraphModule[];
  upgradeManifests?: readonly UpgradeManifest<readonly number[]>[] | undefined;
  processorFactory?: ProcessorFactoryBuilder;
  /**
   * Optional: tool descriptors this package offers to the in-browser AI
   * assistant (merged into the chat agent's tool set by the host app).
   */
  aiTools?: readonly PhAiToolDescriptor[];
};

export type ConfigEntryType = z.infer<typeof ConfigEntryTypeSchema>;

export type ConfigEntry = z.infer<typeof ConfigEntrySchema>;

export type PowerhouseModule = z.infer<typeof PowerhouseModuleSchema>;
export type PieceModule = z.infer<typeof PieceModuleSchema>;
export type Publisher = z.infer<typeof PublisherSchema>;

export type Manifest = z.infer<typeof ManifestSchema>;
