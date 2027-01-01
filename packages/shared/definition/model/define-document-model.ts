import type { DefinitionPath } from "../../document-model/index.js";
import {
  compileDocumentModelVersion,
  type CompiledDocumentModelVersion,
  type DocumentModelCompilationConfig,
  type ModuleDeclaration,
  type OperationDeclaration,
  type OperationReducer,
  type ScopeDeclaration,
  type StateRootDescriptor,
} from "../compiler/compile.js";
import {
  deriveDocumentModelNames,
  deriveModuleTypeName,
} from "../compiler/naming.js";
import {
  isFieldDescriptor,
  isTypeDescriptor,
} from "../dsl/descriptor-registry.js";
import { ph } from "../dsl/field.js";
import { isPlainObject } from "../dsl/field-options.js";
import { errorListingOf } from "../dsl/operation-error-registry.js";
import type { InputDescriptor, ObjectFields } from "../dsl/types.js";
import {
  rejectionReceived,
  snapshotDataRecord,
  snapshotRecord,
} from "../kernel/data-properties.js";
import { currentModelObserver } from "../kernel/model-creation.js";
import { DefinitionError, describeReceived } from "../kernel/diagnostics.js";
import { isAuthoredSchemaName, isNFC } from "../kernel/primitives.js";
import { modelDiagnostics } from "./diagnostic-codes.js";
import {
  type ModelCollector,
  modelCollector,
  normalizeExamples,
  optionalString,
  requiredString,
  requiredText,
  take,
  takeArray,
} from "./normalize.js";
import { isRecordingModel, RECORDING_MODELS } from "./recording-models.js";
import type {
  ContextFor,
  DocumentModelConfig,
  DocumentModelVersionDefinition,
  ModelModuleToken,
  ModelOperationToken,
  RecordingModelContext,
} from "./types.js";

const moduleDeclarations = new WeakMap<
  ModelModuleToken,
  { readonly contextId: symbol; readonly declaration: ModuleDeclaration }
>();
const compiledVersions = new WeakMap<
  DocumentModelVersionDefinition,
  CompiledDocumentModelVersion
>();
export function compiledVersionOf(
  value: unknown,
): CompiledDocumentModelVersion | undefined {
  return value !== null && typeof value === "object"
    ? compiledVersions.get(value as DocumentModelVersionDefinition)
    : undefined;
}

function notExactEmptyObject(value: unknown): string | undefined {
  const otherPrototype = "an object whose prototype is not Object.prototype";
  const snapshot = snapshotRecord(value, [], []);
  if (!snapshot.ok) {
    if (snapshot.reason === "unknown-key") return "a nonempty object";
    if (snapshot.reason === "custom-prototype") return otherPrototype;
    return rejectionReceived(snapshot);
  }
  try {
    return Object.getPrototypeOf(value) === Object.prototype
      ? undefined
      : otherPrototype;
  } catch {
    return "inspection-failed";
  }
}

function stateRoot(
  collector: ModelCollector,
  candidate: unknown,
  expectedName: string,
  path: DefinitionPath,
): StateRootDescriptor | undefined {
  if (
    isTypeDescriptor(candidate) &&
    candidate.kind === "object" &&
    candidate.name === expectedName
  ) {
    return candidate as StateRootDescriptor;
  }
  collector.add({
    code: "PH-DM-STATE-ROOT-INVALID",
    path,
    message: `A state root must be a ph.object named ${expectedName}.`,
    expected: `ph.object(${JSON.stringify(expectedName)}, { fields: { ... } })`,
    received: isTypeDescriptor(candidate)
      ? `${candidate.kind} ${JSON.stringify(candidate.name)}`
      : candidate === undefined
        ? "absent"
        : describeReceived(candidate),
    repair: `Declare this scope as ph.object(${JSON.stringify(expectedName)}, { fields: { ... } }); the root name is derived from the model name.`,
  });
  return undefined;
}

const SCOPE_DECLARATION_KEYS = ["schema", "initialValue", "examples"];

function normalizeScope(
  collector: ModelCollector,
  value: unknown,
  scope: "global" | "local",
  expectedName: string,
): ScopeDeclaration | undefined {
  const path: DefinitionPath = ["scopes", scope];
  const declaration = take(
    collector,
    snapshotRecord(value, SCOPE_DECLARATION_KEYS, path),
    SCOPE_DECLARATION_KEYS,
  );
  if (declaration === undefined) return undefined;
  const examples = normalizeExamples(collector, declaration.examples, [
    ...path,
    "examples",
  ]);
  const initialValuePath = [...path, "initialValue"];
  if (scope === "local" && declaration.schema === null) {
    const refused = notExactEmptyObject(declaration.initialValue);
    if (refused === undefined)
      return { root: null, initialValue: {}, examples };
    collector.add({
      code: "PH-DM-INITIAL-VALUE-INVALID",
      path: initialValuePath,
      message:
        "An empty local scope requires an exact empty plain JSON object as its initial value.",
      expected: "{}",
      received: refused,
      repair: "Use local: { schema: null, initialValue: {} }.",
    });
    return undefined;
  }
  const root = stateRoot(collector, declaration.schema, expectedName, [
    ...path,
    "schema",
  ]);
  if (root === undefined) return undefined;
  const initialValue = snapshotDataRecord(
    declaration.initialValue,
    undefined,
    initialValuePath,
  );
  if (!initialValue.ok) {
    collector.add({
      code: "PH-DM-INITIAL-VALUE-INVALID",
      path: initialValue.path.map((segment) =>
        typeof segment === "number" ? segment : String(segment),
      ),
      message: "An initial value must contain only plain data properties.",
      expected: "a plain data object",
      received: rejectionReceived(initialValue),
      repair:
        "Use a plain object with enumerable string-keyed data properties.",
    });
    return undefined;
  }
  return { root, initialValue: initialValue.value, examples };
}

const CONFIG_KEYS = [
  "id",
  "name",
  "description",
  "extension",
  "version",
  "author",
  "changeLog",
  "scopes",
];
const SCOPE_MAP_KEYS = ["auxiliaryTypes", "global", "local"];

function rejectAuthorization(
  collector: ModelCollector,
  container: unknown,
  path: DefinitionPath,
): boolean {
  let keys: readonly string[] = [];
  try {
    if (container !== null && typeof container === "object") {
      keys = Object.getOwnPropertyNames(container);
    }
  } catch {
    // The snapshot reports an object that cannot be inspected.
  }
  if (!keys.includes("auth")) return false;
  collector.add({
    code: "PH-AUTH-UNSUPPORTED",
    path: [...path, "auth"],
    message:
      "A document model cannot declare authorization; core V1 rejects a model auth declaration.",
    expected: "no auth declaration",
    received: "auth",
    repair:
      "Remove the auth declaration. Platform authorization state and its runtime behavior are unchanged and stay outside the model declaration.",
  });
  return true;
}

function normalizeScopes(
  collector: ModelCollector,
  value: unknown,
  names: { readonly global: string; readonly local: string },
): DocumentModelCompilationConfig["scopes"] | undefined {
  const path: DefinitionPath = ["scopes"];
  const declaresAuth = rejectAuthorization(collector, value, path);
  const snapshot = snapshotRecord(value, SCOPE_MAP_KEYS, path, ["auth"]);
  if (!snapshot.ok && snapshot.reason === "unknown-key") {
    collector.add({
      code: "PH-DM-SCOPE-UNSUPPORTED",
      path: [...path, snapshot.key],
      message: `Scope ${JSON.stringify(snapshot.key)} cannot be declared; DocumentSpecification.state describes global and local only.`,
      expected: "global or local",
      received: snapshot.key,
      repair:
        "Remove the scope. auth, document, and header stay platform concerns, and runtime action scopes keep their current handling.",
    });
    return undefined;
  }
  const scopes = take(collector, snapshot, SCOPE_MAP_KEYS);
  if (scopes === undefined || declaresAuth) return undefined;

  const auxiliary =
    scopes.auxiliaryTypes === undefined
      ? []
      : (takeArray(collector, scopes.auxiliaryTypes, [
          ...path,
          "auxiliaryTypes",
        ]) ?? []);
  const auxiliaryTypes = auxiliary.flatMap((candidate, index) => {
    if (isTypeDescriptor(candidate)) return [candidate];
    collector.add({
      code: "PH-DM-DECLARATION-INVALID",
      path: [...path, "auxiliaryTypes", index],
      message:
        "An auxiliary type must be a named type created by a ph builder.",
      expected: "a named type descriptor",
      received: describeReceived(candidate),
      repair:
        "List descriptors returned by ph.enum, ph.object, ph.input, ph.interface, or ph.union.",
    });
    return [];
  });

  if (scopes.global === undefined) {
    collector.add({
      code: "PH-DM-DECLARATION-INVALID",
      path: [...path, "global"],
      message:
        "A document model must declare a global scope; only local can be omitted.",
      expected: "a global scope declaration",
      received: "absent",
      repair: `Add global: { schema: ph.object(${JSON.stringify(names.global)}, { fields: { ... } }), initialValue: { ... } }.`,
    });
  }
  const global =
    scopes.global === undefined
      ? undefined
      : normalizeScope(collector, scopes.global, "global", names.global);
  const local =
    scopes.local === undefined
      ? { root: null, initialValue: {}, examples: [] }
      : normalizeScope(collector, scopes.local, "local", names.local);
  if (global === undefined || global.root === null || local === undefined) {
    return undefined;
  }
  return { auxiliaryTypes, global: { ...global, root: global.root }, local };
}

function normalizeConfig(
  collector: ModelCollector,
  input: unknown,
): DocumentModelCompilationConfig | undefined {
  const declaresAuth = rejectAuthorization(collector, input, []);
  const config = take(
    collector,
    snapshotRecord(input, CONFIG_KEYS, [], ["auth"]),
    CONFIG_KEYS,
  );
  if (config === undefined || declaresAuth) return undefined;

  const id = requiredString(collector, config.id, ["id"]);
  const name = requiredString(collector, config.name, ["name"]);
  const description = requiredText(collector, config.description, [
    "description",
  ]);
  // The stored format allows an empty extension, and a model converted from
  // it keeps that.
  const extension = requiredText(collector, config.extension, ["extension"]);
  const version = config.version;
  const validVersion =
    typeof version === "number" && Number.isSafeInteger(version) && version > 0;
  if (!validVersion) {
    collector.add({
      code: "PH-DM-DECLARATION-INVALID",
      path: ["version"],
      message: "A model version must be a positive safe integer.",
      expected: "a positive safe integer",
      received:
        typeof version === "number"
          ? String(version)
          : describeReceived(version),
      repair: "Use version: 1, or the next integer for a later version.",
    });
  }
  const author = take(
    collector,
    snapshotRecord(config.author, ["name", "website"], ["author"]),
    ["name", "website"],
  );
  const authorName =
    author === undefined
      ? undefined
      : requiredString(collector, author.name, ["author", "name"]);
  const website =
    author === undefined
      ? null
      : optionalString(collector, author.website, ["author", "website"]);
  const changeLogEntries =
    config.changeLog === undefined
      ? []
      : (takeArray(collector, config.changeLog, ["changeLog"]) ?? []);
  const changeLog = changeLogEntries.flatMap((entry, index) => {
    const line = requiredString(collector, entry, ["changeLog", index]);
    return line === undefined ? [] : [line];
  });

  if (id === undefined || name === undefined) return undefined;
  const names = deriveDocumentModelNames({ id, name });
  const scopes = normalizeScopes(collector, config.scopes, {
    global: names.globalStateRootName,
    local: names.localStateRootName,
  });
  if (
    scopes === undefined ||
    description === undefined ||
    extension === undefined ||
    authorName === undefined ||
    website === undefined ||
    !validVersion
  ) {
    return undefined;
  }
  return {
    id,
    name,
    description,
    extension,
    version: version as number,
    author: { name: authorName, website },
    changeLog,
    names,
    scopes,
  };
}

const OPERATION_KEYS = [
  "description",
  "input",
  "errors",
  "examples",
  "template",
  "reducerTemplate",
  "reduce",
];

/** Whether `errors` is a record such as `{ LimitReached: { code } }`. */
function isErrorRecord(value: unknown): boolean {
  return (
    describeReceived(value) === "object" && errorListingOf(value) === undefined
  );
}

function normalizeErrors(
  collector: ModelCollector,
  value: unknown,
  path: DefinitionPath,
): readonly unknown[] {
  if (value === undefined) return [];
  const received = describeReceived(value);
  if (received === "array") return takeArray(collector, value, path) ?? [];
  collector.add({
    code: "PH-DM-DECLARATION-INVALID",
    path,
    message: "An operation's errors must be a list.",
    expected: "a list of ph.error classes",
    received,
    repair:
      "Declare each error with ph.error and list it, as in errors: [ItemNotFound].",
  });
  return [];
}

type OperationStage = {
  readonly declarations: Map<object, Omit<OperationDeclaration, "key">>;
  readonly rejected: Set<object>;
  /** Operations whose `errors` is a record. */
  readonly errorRecords: Set<unknown>;
  /** Mistakes in an operation's `input`, held until its key is known. */
  readonly inputErrors: Map<object, DefinitionError>;
};

function inputRepair(value: unknown): string {
  if (value === null) return "Leave input out if the operation takes none.";
  if (value === undefined) {
    return "Leave input out if the operation takes none. If you did declare it, its value was undefined: check for a circular import, and forward an optional input as ...(input && { input }).";
  }
  if (isTypeDescriptor(value)) {
    const type = value.name ?? "Type";
    if (value.kind === "union") {
      return "An input can't hold a union. Pass the fields the operation takes, as in input: { id: ph.OID() }.";
    }
    return value.kind === "object" || value.kind === "interface"
      ? `Pass the type's fields, as in input: ${type}.fields, or only the ones the operation takes.`
      : `Put the type in a field, as in input: { value: ph.ref(${type}) }.`;
  }
  return isFieldDescriptor(value)
    ? "Give the field a name, as in input: { id: ph.OID() }."
    : "Write the fields in an object literal, as in input: { id: ph.OID() }.";
}

/** Refuses an entry that shows the author meant `ph.input` options or a nested input. */
function assertInputEntry(key: string, member: unknown): void {
  const refuse = (message: string, repair: string) =>
    modelDiagnostics.fail({
      code: "PH-DM-DECLARATION-INVALID",
      path: ["options", "fields", key],
      message,
      expected: "a field, such as ph.String()",
      received: describeReceived(member),
      repair,
    });
  if (key === "description" && typeof member === "string") {
    refuse(
      "`description` is an option of ph.input, and this is not a ph.input.",
      "Describe the input with ph.input({ description, fields: { ... } }). A field named description is description: ph.String().",
    );
  }
  if (!isPlainObject(member)) return;
  if (key === "fields") {
    refuse(
      "`fields` is an option of ph.input, and this is not a ph.input.",
      "Wrap the object, as in input: ph.input({ fields: { ... } }), or write the fields directly, as in input: { id: ph.OID() }.",
    );
  }
  refuse(
    `Field ${JSON.stringify(key)} holds an object, and a field cannot declare its own fields.`,
    `Declare the object as ph.input("NameInput", { fields: { ... } }) and use it with ${key}: ph.ref(NameInput). For one value, call a scalar, as in ${key}: ph.String({ required: true }).`,
  );
}

/** Builds the `ph.input` that an operation's `input` stands for. */
function toInputDescriptor(value: unknown): InputDescriptor {
  if (isTypeDescriptor(value) && value.kind === "input") {
    return value as InputDescriptor;
  }
  if (
    describeReceived(value) !== "object" ||
    isTypeDescriptor(value) ||
    isFieldDescriptor(value)
  ) {
    return modelDiagnostics.fail({
      code: "PH-DM-DECLARATION-INVALID",
      path: ["options", "fields"],
      message:
        "An operation's input must be a ph.input or an object of fields.",
      expected: "a ph.input, or an object of fields",
      received: isTypeDescriptor(value)
        ? `the ${value.kind} type ${JSON.stringify(value.name)}`
        : isFieldDescriptor(value)
          ? "one field"
          : describeReceived(value),
      repair: inputRepair(value),
    });
  }
  if (isPlainObject(value)) {
    for (const [key, member] of Object.entries(value)) {
      assertInputEntry(key, member);
    }
  }
  return ph.input({ fields: value as ObjectFields });
}

/** Reports each held input mistake under the operation that declares it. */
function reportInputErrors(
  collector: ModelCollector,
  inputErrors: ReadonlyMap<object, DefinitionError>,
  operationMap: Readonly<Record<string, unknown>>,
): void {
  for (const [token, error] of inputErrors) {
    const key = Object.keys(operationMap).find(
      (operationKey) => operationMap[operationKey] === token,
    );
    const path: DefinitionPath =
      key === undefined
        ? ["operations", "input"]
        : ["module", "operations", key, "input"];
    // ph.input reports a field under options/fields.
    collector.merge(
      error.diagnostics.map((entry) => ({
        ...entry,
        path: [...path, ...entry.path.slice(2)],
      })),
    );
  }
}

const builtTokens = new WeakSet<object>();

function operationBuilder(
  collector: ModelCollector,
  stage: OperationStage,
  scope: OperationDeclaration["scope"],
) {
  return (input: unknown): ModelOperationToken => {
    const token: ModelOperationToken = {
      kind: "powerhouse.document-model-operation",
    };
    builtTokens.add(token);
    const reject = () => {
      stage.rejected.add(token);
      return token;
    };
    const path: DefinitionPath = ["operations"];
    const config = take(
      collector,
      snapshotRecord(input, OPERATION_KEYS, path),
      OPERATION_KEYS,
    );
    if (config === undefined) return reject();
    let descriptor: InputDescriptor;
    try {
      // An own `input: undefined` is refused: a circular import makes one, and
      // the operation would silently lose its input.
      descriptor = Object.hasOwn(config, "input")
        ? toInputDescriptor(config.input)
        : ph.input({ fields: {} });
    } catch (error) {
      if (!(error instanceof DefinitionError)) throw error;
      stage.inputErrors.set(token, error);
      return reject();
    }
    if (scope === "document") {
      if (config.reduce !== undefined) {
        collector.add({
          code: "PH-DM-DECLARATION-INVALID",
          path: [...path, "reduce"],
          message:
            "A document operation is only recorded, so it can't declare a reducer.",
          expected: "no reduce",
          received: describeReceived(config.reduce),
          repair:
            "Remove reduce, or declare the operation with global or local.",
        });
        return reject();
      }
    } else if (typeof config.reduce !== "function") {
      collector.add({
        code: "PH-DM-DECLARATION-INVALID",
        path: [...path, "reduce"],
        message: "An operation must declare one reducer.",
        expected: "reduce(state, input, ctx)",
        received:
          config.reduce === undefined
            ? "absent"
            : describeReceived(config.reduce),
        repair: "Add reduce(state, input, ctx) to the operation declaration.",
      });
      return reject();
    }
    const declaresRecord = isErrorRecord(config.errors);
    if (declaresRecord) stage.errorRecords.add(token);
    const text = (key: string) =>
      optionalString(collector, config[key], [...path, key]) ?? null;
    stage.declarations.set(token, {
      scope,
      input: descriptor,
      description: text("description"),
      errors: declaresRecord
        ? []
        : normalizeErrors(collector, config.errors, [...path, "errors"]),
      examples: normalizeExamples(collector, config.examples, [
        ...path,
        "examples",
      ]),
      template: text("template"),
      reducerTemplate: text("reducerTemplate"),
      reduce: config.reduce as OperationReducer | undefined,
    });
    return token;
  };
}

function normalizeModuleKey(
  collector: ModelCollector,
  key: unknown,
): string | undefined {
  const path: DefinitionPath = ["modules", "key"];
  const moduleKey = requiredString(collector, key, path);
  if (moduleKey === undefined) return undefined;
  if (!isNFC(moduleKey)) {
    collector.add({
      code: "PH-DM-IDENTITY-INVALID",
      path,
      message:
        "A module key is an identity segment, so it must already be in Unicode NFC.",
      expected: "a module key in Unicode NFC",
      received: moduleKey,
      repair: "Rewrite the module key in Unicode NFC.",
    });
    return undefined;
  }
  const typeName = deriveModuleTypeName(moduleKey);
  if (!isAuthoredSchemaName(typeName)) {
    collector.add({
      code: "PH-DM-DECLARATION-INVALID",
      path,
      message: `Module key ${JSON.stringify(moduleKey)} derives the invalid type name ${JSON.stringify(typeName)}.`,
      expected: "a key whose PascalCase spelling is a GraphQL name",
      received: moduleKey,
      repair: "Use a module key such as lineItems or line-items.",
    });
    return undefined;
  }
  return moduleKey;
}

function reportErrorRecords(
  collector: ModelCollector,
  operationKeys: readonly string[],
): void {
  if (operationKeys.length === 0) return;
  collector.add({
    code: "PH-DM-DECLARATION-INVALID",
    path: ["module", "operations", operationKeys[0], "errors"],
    message: `An operation's errors must be a list of ph.error classes, and these operations declare a record: ${operationKeys.map((key) => JSON.stringify(key)).join(", ")}.`,
    expected: "errors: [ItemNotFound]",
    received: "object",
    repair:
      "Run ph migrate --document-models to rewrite them, or declare each error with ph.error and list its class, as in errors: [ItemNotFound].",
  });
}

function normalizeModule(
  collector: ModelCollector,
  key: unknown,
  config: unknown,
  documentType: string,
): ModuleDeclaration | undefined {
  const moduleKey = normalizeModuleKey(collector, key);
  const declaration = take(
    collector,
    snapshotRecord(config, ["description", "operations"], ["module"]),
    ["description", "operations"],
  );
  if (declaration === undefined || moduleKey === undefined) return undefined;
  const description = optionalString(collector, declaration.description, [
    "module",
    "description",
  ]);
  if (typeof declaration.operations !== "function") {
    collector.add({
      code: "PH-DM-DECLARATION-INVALID",
      path: ["module", "operations"],
      message: "Module operations must be declared by a callback.",
      expected: "operations: ({ global, local }) => ({ ... })",
      received:
        declaration.operations === undefined
          ? "absent"
          : describeReceived(declaration.operations),
      repair: "Use operations: ({ global, local }) => ({ ... }).",
    });
    return undefined;
  }
  const stage: OperationStage = {
    declarations: new Map(),
    rejected: new Set(),
    errorRecords: new Set(),
    inputErrors: new Map(),
  };
  const declared = (declaration.operations as (builders: object) => unknown)({
    global: operationBuilder(collector, stage, "global"),
    local: operationBuilder(collector, stage, "local"),
    document: operationBuilder(collector, stage, "document"),
  });
  const operationMap = take(
    collector,
    snapshotRecord(declared, undefined, ["module", "operations"]),
    [],
  );
  reportInputErrors(collector, stage.inputErrors, operationMap ?? {});
  if (operationMap === undefined) return undefined;
  reportErrorRecords(
    collector,
    Object.keys(operationMap).filter((operationKey) =>
      stage.errorRecords.has(operationMap[operationKey]),
    ),
  );
  const operations: OperationDeclaration[] = [];
  const seen = new Map<object, string>();
  for (const [operationKey, candidate] of Object.entries(operationMap)) {
    const path: DefinitionPath = ["module", "operations", operationKey];
    if (!isAuthoredSchemaName(operationKey) || !isNFC(operationKey)) {
      collector.add({
        code: "PH-DM-DECLARATION-INVALID",
        path,
        message: `Operation key ${JSON.stringify(operationKey)} must be a GraphQL name in Unicode NFC, because the action type, input type, and creator key derive from it.`,
        expected: "a GraphQL name such as addLineItem",
        received: operationKey,
        repair: "Rename the operation key.",
      });
      continue;
    }
    const token =
      candidate !== null && typeof candidate === "object"
        ? (candidate as ModelOperationToken)
        : undefined;
    const operation =
      token === undefined ? undefined : stage.declarations.get(token);
    if (token === undefined || operation === undefined) {
      if (token !== undefined && stage.rejected.has(token)) continue;
      collector.add({
        code: "PH-DM-DECLARATION-INVALID",
        path,
        message:
          "An operation entry must be the value a scope builder of this operations callback returned.",
        expected: "an operation token of this operations callback",
        received:
          token !== undefined && builtTokens.has(token)
            ? "an operation token this operations callback did not build"
            : describeReceived(candidate),
        repair:
          "Wrap the operation declaration with the scope builder the operations callback receives.",
      });
      continue;
    }
    const firstKey = seen.get(token);
    if (firstKey !== undefined) {
      collector.add({
        code: "PH-DM-DECLARATION-INVALID",
        path,
        message: `This operation token is already assigned to ${JSON.stringify(firstKey)}.`,
        expected: "one scope-builder call per operation",
        received: operationKey,
        repair: "Call the scope builder separately for each operation.",
        related: [
          {
            path: ["module", "operations", firstKey],
            message: "The token was first assigned here.",
          },
        ],
      });
      continue;
    }
    seen.set(token, operationKey);
    if (operation.scope === "document" && !isRecordingModel(documentType)) {
      collector.add({
        code: "PH-DM-SCOPE-UNSUPPORTED",
        path: [...path, "scope"],
        message: `Operation ${JSON.stringify(operationKey)} is a document operation, and only ${RECORDING_MODELS.join(", ")} may declare one.`,
        expected: "global or local",
        received: "document",
        repair:
          "Declare the operation with global or local. Everyone who can read a document can read its document scope.",
      });
      continue;
    }
    operations.push({ ...operation, key: operationKey });
  }
  return {
    key: moduleKey,
    description: description ?? null,
    operations,
  };
}

function versionModules(
  collector: ModelCollector,
  contextId: symbol,
  documentType: string,
  versionConfig: unknown,
): { modules: readonly ModuleDeclaration[]; indexes?: unknown } {
  const declaration = take(
    collector,
    snapshotRecord(versionConfig, ["modules", "indexes"], ["version"]),
    ["modules", "indexes"],
  );
  if (
    declaration &&
    Object.hasOwn(declaration, "indexes") &&
    typeof declaration.indexes !== "function"
  ) {
    collector.add({
      code: "PH-DM-INDEX-REFERENCE",
      path: ["indexes"],
      message:
        "A version's indexes must be declared by a synchronous callback.",
      repair:
        "Use indexes: ({ doc, index }) => ({ byName: index(doc.header.name) }).",
    });
  }
  const modules =
    declaration === undefined
      ? undefined
      : takeArray(collector, declaration.modules, ["modules"]);
  if (modules === undefined) {
    collector.add({
      code: "PH-DM-DECLARATION-INVALID",
      path: ["modules"],
      message: "A model version requires an array of module tokens.",
      expected: "modules: [oneModule, anotherModule]",
      received: "absent",
      repair: "Pass every module token of this version in one array.",
    });
    return { modules: [] };
  }
  const declarations = modules.flatMap((module, index) => {
    const entry =
      module !== null && typeof module === "object"
        ? moduleDeclarations.get(module as ModelModuleToken)
        : undefined;
    if (entry?.contextId === contextId) return [entry.declaration];
    if (entry !== undefined) {
      collector.add({
        code: "PH-DM-DECLARATION-INVALID",
        path: ["modules", index],
        message:
          "This module was created by a different document-model context.",
        expected: `a module of ${JSON.stringify(documentType)}`,
        received: "a module of another document-model context",
        repair:
          "Pass only the modules returned by this context's module() call; a same-shaped state type does not make another model's module this one's.",
      });
      return [];
    }
    collector.add({
      code: "PH-DM-DECLARATION-INVALID",
      path: ["modules", index],
      message: "A version member is not a document-model module token.",
      expected: "a module token returned by context.module",
      received: describeReceived(module),
      repair: "Pass only the values returned by this context's module().",
    });
    return [];
  });
  return { modules: declarations, indexes: declaration?.indexes };
}

/**
 * Declares a document model version from `ph` descriptors.
 * The context's `module()` declares operations and `version()` compiles them
 * into a token for `materialize` or `defineDocumentModelFamily`.
 */
export function defineDocumentModel<
  const TGlobal extends StateRootDescriptor,
  const TLocal extends StateRootDescriptor | null = null,
  const TVersion extends number = number,
  const TId extends string = string,
>(
  config: DocumentModelConfig<TGlobal, TLocal, TVersion, TId>,
): ContextFor<TId, TGlobal, TLocal, TVersion> {
  const contextId = Symbol("powerhouse.document-model-context");
  const configCollector = modelCollector();
  const normalized = normalizeConfig(configCollector, config);
  configCollector.throwIfFailed();
  if (normalized === undefined) {
    throw new TypeError(
      "The document-model declaration could not be normalized.",
    );
  }
  const definitionRef = {
    kind: "document-model" as const,
    key: normalized.id,
    version: normalized.version,
  };

  const context: RecordingModelContext<TGlobal, TLocal, TVersion> = {
    module(key, moduleConfig) {
      const collector = modelCollector(definitionRef);
      const declaration = normalizeModule(
        collector,
        key,
        moduleConfig,
        normalized.id,
      );
      collector.throwIfFailed();
      if (declaration === undefined) {
        throw new TypeError("The module declaration could not be normalized.");
      }
      const token = { kind: "powerhouse.document-model-module" } as const;
      moduleDeclarations.set(token, { contextId, declaration });
      return token;
    },
    version(versionConfig) {
      const collector = modelCollector(definitionRef);
      const { modules, indexes } = versionModules(
        collector,
        contextId,
        normalized.id,
        versionConfig,
      );
      collector.throwIfFailed();
      const compiled = collector.capture(() =>
        compileDocumentModelVersion(normalized, modules, indexes),
      );
      collector.throwIfFailed();
      if (compiled === undefined) {
        throw new TypeError("The model version could not be compiled.");
      }
      const token = {
        kind: "powerhouse.document-model-version",
        version: normalized.version as TVersion,
        documentType: normalized.id,
      } as const;
      compiledVersions.set(token, compiled);
      return token;
    },
  };
  currentModelObserver()?.({ id: normalized.id, version: normalized.version });
  // Record-only builders are typed only for the models that may use them.
  return context as ContextFor<TId, TGlobal, TLocal, TVersion>;
}
