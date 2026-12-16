/**
 * Rewrites a model written with `defineDocumentModel` from the record form of
 * operation errors, `errors: { Key: { code } }`, to the list form: one
 * `ph.error` declaration per name in the errors.ts beside the version's
 * definition (v<N>/errors.ts), listed by each operation.
 */
import { createHash } from "node:crypto";
import { posix } from "node:path";
import {
  type CallExpression,
  Node,
  type ObjectLiteralExpression,
  type PropertyAccessExpression,
  type ShorthandPropertyAssignment,
  type StringLiteral,
  type Symbol as TsMorphSymbol,
  type Project,
  type PropertyAssignment,
  type SourceFile,
  SyntaxKind,
} from "ts-morph";
import { formatFileText } from "../../utils/format-with-prettier.js";
import { topLevelBindings } from "./modules.js";
import {
  CODE_FILE,
  type DocumentModelMigrationFile,
  type DocumentModelMigrationRefusal,
  formatOptionsOf,
  type Input,
  isTestFile,
  literal,
  migrationInput,
  migrationProject,
  sourceFile,
  unwrapExpression,
} from "./context.js";
import { resolveSpecifier, specifierFor } from "./imports.js";
import {
  type DeclaredError,
  declarationText,
  type ErrorDeclaration,
  errorCodeTypeText,
  entriesText,
  errorsFileHeader,
  instanceofNotes,
  isRefusal,
  operationKey,
  reportedErrorCode,
  resolvedImportBindings,
  typeUses,
  unlistedDeclaration,
  valueImportsFrom,
  versionErrors,
  type VersionErrors,
} from "./operation-errors.js";

/** @experimental One error, as its record form stored it. */
export type RecordedError = {
  /** The record key, which the error's id derives from. */
  readonly key: string;
  readonly name: string;
  readonly code: string;
  readonly description: string | null;
  readonly template: string | null;
};

/** @experimental The outcome of rewriting one model's record-form errors. */
export type RecordFormErrorsMigration =
  | { readonly kind: "unchanged"; readonly dirName: string }
  | {
      readonly kind: "refused";
      readonly dirName: string;
      readonly refusals: readonly DocumentModelMigrationRefusal[];
    }
  | {
      readonly kind: "converted";
      readonly dirName: string;
      /** The document type the latest rewritten version declares. */
      readonly documentType: string;
      readonly versions: readonly number[];
      readonly files: readonly DocumentModelMigrationFile[];
      /**
       * Each module file that holds a record, by path, with a list of one
       * placeholder error in place of every record, so that the model loads.
       */
      readonly placeheld: ReadonlyMap<string, string>;
      /** The errors of each record, by the name of its placeholder error. */
      readonly recorded: ReadonlyMap<string, readonly RecordedError[]>;
      readonly notes: readonly string[];
    };

/** A model version, as its `defineDocumentModel({ id, version })` call declares it. */
type ModelVersion = {
  readonly version: number;
  /** Undefined when `id` is not a string ph migrate can read. */
  readonly documentType: string | undefined;
  /** v<N>/errors.ts, or errors.ts beside a model written in one file. */
  readonly errorsPath: string;
  /** The file that calls `defineDocumentModel`. */
  readonly definitionPath: string;
};

type RecordOperation = {
  readonly model: ModelVersion;
  readonly module: string;
  readonly operation: string;
  readonly file: SourceFile;
  readonly path: string;
  /** The `errors` member that holds the record. */
  readonly member: PropertyAssignment;
  readonly errors: readonly (DeclaredError & RecordedError)[];
};

const TEXT_OPTIONS = new Set(["code", "name", "description", "template"]);

/** The member name of a property, when it is an identifier or a string. */
function memberName(member: Node): string | undefined {
  if (
    !Node.isPropertyAssignment(member) &&
    !Node.isMethodDeclaration(member) &&
    !Node.isShorthandPropertyAssignment(member)
  ) {
    return undefined;
  }
  const name = member.getNameNode();
  return Node.isIdentifier(name)
    ? name.getText()
    : Node.isStringLiteral(name)
      ? name.getLiteralValue()
      : undefined;
}

/** Whether `config` is an operation config: `{ input, errors, reduce }`. */
function isOperationConfig(config: Node | undefined): boolean {
  if (!Node.isObjectLiteralExpression(config)) return false;
  const members = new Set(config.getProperties().map(memberName));
  return members.has("reduce") && members.has("input");
}

/** The `errors` record of each operation: `{ input, errors: { ... }, reduce }`. */
function recordMembers(file: SourceFile): PropertyAssignment[] {
  return file
    .getDescendantsOfKind(SyntaxKind.PropertyAssignment)
    .filter(
      (member) =>
        memberName(member) === "errors" &&
        Node.isObjectLiteralExpression(
          unwrapExpression(member.getInitializerOrThrow()),
        ) &&
        isOperationConfig(member.getParent()),
    );
}

/** Whether `statement` is `const <name> = ph.error(...)`. */
function declaresError(statement: Node, name: string): boolean {
  const value = Node.isVariableStatement(statement)
    ? statement
        .getDeclarations()
        .find((declaration) => declaration.getName() === name)
        ?.getInitializer()
    : undefined;
  if (!Node.isCallExpression(value)) return false;
  const callee = value.getExpression();
  return (
    Node.isPropertyAccessExpression(callee) && callee.getName() === "error"
  );
}

/** The object literal a {@link recordMembers} member holds. */
const recordOf = (member: PropertyAssignment) =>
  unwrapExpression(member.getInitializerOrThrow()) as ObjectLiteralExpression;

/**
 * The `errors` members of operations that hold a record the rewrite cannot
 * edit in place: `errors: someRecord` or a shorthand `errors`. A value whose
 * type is not known to be a record, such as an imported list, is left alone.
 */
function heldRecords(file: SourceFile): Node[] {
  return [
    ...file.getDescendantsOfKind(SyntaxKind.PropertyAssignment),
    ...file.getDescendantsOfKind(SyntaxKind.ShorthandPropertyAssignment),
  ].filter((member) => {
    if (
      memberName(member) !== "errors" ||
      !isOperationConfig(member.getParent())
    ) {
      return false;
    }
    const value = Node.isPropertyAssignment(member)
      ? unwrapExpression(member.getInitializerOrThrow())
      : member;
    if (
      Node.isObjectLiteralExpression(value) ||
      Node.isArrayLiteralExpression(value)
    ) {
      return false;
    }
    const type = value.getType();
    return (
      type.isObject() &&
      !type.isArray() &&
      !type.isReadonlyArray() &&
      !type.isTuple()
    );
  });
}

/** The key of the operation an operation config is declared under: `addItem: scopes.global({ ... })`. */
function operationOf(config: ObjectLiteralExpression): string | undefined {
  const call = config.getParent();
  if (!Node.isCallExpression(call)) return undefined;
  const member = call.getParent();
  return member === undefined ? undefined : memberName(member);
}

/** The `model.module("items", { ... })` call an operation belongs to. */
function moduleCallOf(
  config: ObjectLiteralExpression,
): CallExpression | undefined {
  return config
    .getAncestors()
    .find(
      (call): call is CallExpression =>
        Node.isCallExpression(call) &&
        Node.isPropertyAccessExpression(call.getExpression()) &&
        (call.getExpression() as PropertyAccessExpression).getName() ===
          "module" &&
        Node.isStringLiteral(call.getArguments().at(0)),
    );
}

const isDefinitionCall = (node: Node | undefined): node is CallExpression =>
  Node.isCallExpression(node) &&
  node.getExpression().getText().endsWith("defineDocumentModel");

/** The variable a shorthand option names, through an import. */
function shorthandValue(
  option: ShorthandPropertyAssignment,
): TsMorphSymbol | undefined {
  const symbol = option.getValueSymbol();
  return symbol?.isAlias() ? symbol.getAliasedSymbol() : symbol;
}

/** The literal value of a member of a `defineDocumentModel` config: `id: "a/b"` or `id: TYPE`. */
function literalOption(
  config: ObjectLiteralExpression,
  name: string,
): string | number | undefined {
  const option = config.getProperty(name);
  // A shorthand's own type is widened; the variable it names keeps its literal.
  const type = Node.isPropertyAssignment(option)
    ? unwrapExpression(option.getInitializerOrThrow()).getType()
    : Node.isShorthandPropertyAssignment(option)
      ? shorthandValue(option)?.getValueDeclaration()?.getType()
      : undefined;
  const literal =
    type?.isStringLiteral() || type?.isNumberLiteral()
      ? type.getLiteralValue()
      : undefined;
  return typeof literal === "string" || typeof literal === "number"
    ? literal
    : undefined;
}

/**
 * The `defineDocumentModel` call an expression names: the call itself, a
 * wrapper call it is an argument of, or a variable that holds either, through
 * imports, namespaces and other variables.
 */
function definitionCallOf(
  expression: Node,
  seen = new Set<Node>(),
): CallExpression | undefined {
  const value = unwrapExpression(expression);
  if (isDefinitionCall(value)) return value;
  // A wrapper around the call: `withDefaults(defineDocumentModel({ ... }))`.
  if (Node.isCallExpression(value)) {
    return value.getArguments().map(unwrapExpression).find(isDefinitionCall);
  }
  // `todoModel`, or `definition.todoModel` through a namespace import.
  const name = Node.isIdentifier(value)
    ? value
    : Node.isPropertyAccessExpression(value)
      ? value.getNameNode()
      : undefined;
  const symbol = name?.getSymbol();
  const target = symbol?.isAlias() ? symbol.getAliasedSymbol() : symbol;
  for (const declaration of target?.getDeclarations() ?? []) {
    const initializer = Node.isVariableDeclaration(declaration)
      ? declaration.getInitializer()
      : undefined;
    if (initializer === undefined || seen.has(initializer)) continue;
    seen.add(initializer);
    const call = definitionCallOf(initializer, seen);
    if (call !== undefined) return call;
  }
  return undefined;
}

/**
 * The one `defineDocumentModel` call in the `v<N>/` directory of `path`, for a
 * module whose receiver does not name the model itself, such as a parameter of
 * a function that builds the module.
 */
function versionDirectoryDefinition(
  project: Project,
  input: Input,
  root: string,
  path: string,
): CallExpression | undefined {
  const version = /^\/(v\d+)\//.exec(path.slice(root.length))?.[1];
  if (version === undefined) return undefined;
  const dir = `${root}/${version}/`;
  const calls = [...input.files.keys()]
    .filter(
      (file) =>
        file.startsWith(dir) &&
        /\.tsx?$/.test(file) &&
        !isTestFile(file) &&
        input.files.get(file)!.includes("defineDocumentModel"),
    )
    .flatMap((file) =>
      sourceFile(project, input, file)
        .getDescendantsOfKind(SyntaxKind.CallExpression)
        .filter(isDefinitionCall),
    );
  return calls.length === 1 ? calls[0] : undefined;
}

/**
 * The model version a module call belongs to: the `defineDocumentModel` call
 * its receiver names, in this file or one it imports, or else `fallback`.
 */
function modelVersionOf(
  module: CallExpression,
  fallback: () => CallExpression | undefined,
): ModelVersion | undefined {
  const definition =
    definitionCallOf(
      (module.getExpression() as PropertyAccessExpression).getExpression(),
    ) ?? fallback();
  const config = definition?.getArguments().at(0);
  if (definition === undefined || !Node.isObjectLiteralExpression(config)) {
    return undefined;
  }
  const version = literalOption(config, "version");
  if (typeof version !== "number") return undefined;
  const id = literalOption(config, "id");
  const definitionPath = definition.getSourceFile().getFilePath().slice(1);
  return {
    version,
    documentType: typeof id === "string" ? id : undefined,
    errorsPath: posix.join(posix.dirname(definitionPath), "errors.ts"),
    definitionPath,
  };
}

/**
 * Reads one record: each entry's options must be literals, and an entry's
 * `name` must be its key, since the error's id derives from the key today
 * and from the name afterwards.
 */
function readRecord(
  path: string,
  member: PropertyAssignment,
  of: string,
  operation: string,
  refusals: DocumentModelMigrationRefusal[],
): RecordOperation["errors"] {
  const errors: (DeclaredError & RecordedError)[] = [];
  for (const entry of recordOf(member).getProperties()) {
    const line = entry.getStartLineNumber();
    const key = Node.isPropertyAssignment(entry)
      ? memberName(entry)
      : undefined;
    const value =
      key === undefined
        ? undefined
        : unwrapExpression(
            (entry as PropertyAssignment).getInitializerOrThrow(),
          );
    if (
      key === undefined ||
      value === undefined ||
      !Node.isObjectLiteralExpression(value)
    ) {
      refusals.push({
        file: path,
        line,
        reason: `${of}: an error of ${operation} is not written as \`Key: { code, description }\`, so ph migrate cannot read it.`,
        repair:
          "Write the entry as an object literal under the error's name, then migrate again.",
      });
      continue;
    }
    const options: Record<string, string | null> = {};
    let readable = true;
    for (const option of value.getProperties()) {
      const name = memberName(option);
      const initializer = Node.isPropertyAssignment(option)
        ? unwrapExpression(option.getInitializerOrThrow())
        : undefined;
      if (
        name === undefined ||
        !TEXT_OPTIONS.has(name) ||
        initializer === undefined ||
        !(
          Node.isStringLiteral(initializer) ||
          Node.isNoSubstitutionTemplateLiteral(initializer) ||
          Node.isNullLiteral(initializer)
        )
      ) {
        readable = false;
        break;
      }
      options[name] = Node.isNullLiteral(initializer)
        ? null
        : initializer.getLiteralValue();
    }
    if (!readable) {
      refusals.push({
        file: path,
        line,
        reason: `${of}: error ${key} of ${operation} has an option that is not a string literal, so ph migrate cannot read it.`,
        repair:
          "Write its code, description and template as string literals, then migrate again.",
      });
      continue;
    }
    if (typeof options.name === "string" && options.name !== key) {
      refusals.push({
        file: path,
        line,
        reason: `${of}: error ${key} of ${operation} is named ${literal(options.name)}. Its id derives from the key ${key} today and would derive from the name ${options.name} as a ph.error declaration, so the error's id would change.`,
        repair: `Rename the key to ${options.name}, or remove name so the key names the error, then migrate again. Either changes the error's id.`,
      });
      continue;
    }
    // The record form stores the key as the code when the code is absent.
    errors.push({
      key,
      name: key,
      code: options.code ?? key,
      description: options.description ?? null,
      template: options.template ?? null,
      file: path,
      line,
    });
  }
  return errors;
}

/** The plain error classes of v<N>/errors.ts, with the code each one reports. */
function plainClasses(
  file: SourceFile | undefined,
): Map<string, string | undefined> {
  const classes = new Map<string, string | undefined>();
  for (const declaration of file?.getClasses() ?? []) {
    const name = declaration.getName();
    if (name === undefined || declaration.getExtends()?.getText() !== "Error")
      continue;
    classes.set(name, reportedErrorCode(declaration));
  }
  return classes;
}

/** The header the converter wrote above the classes it kept. */
const ERRORS_HEADER = /\/\*\*\n \* Error classes of version[^]*?\*\/\n/;

/**
 * Rewrites v<N>/errors.ts: each plain class becomes its declaration, and the
 * missing ones are added. A name in `typed` also gets a type.
 */
function rewriteErrorsFile(
  file: SourceFile | undefined,
  documentType: string,
  version: number,
  declarations: readonly ErrorDeclaration[],
  importedTypes: ReadonlySet<string>,
  typed: ReadonlySet<string>,
): string {
  const header = errorsFileHeader(documentType, version);
  const declared = (declaration: ErrorDeclaration) =>
    declarationText(declaration, typed.has(declaration.name));
  if (file === undefined) {
    return `${header}import { ph } from "document-model";\n\n${declarations
      .map(declared)
      .join("\n\n")}\n`;
  }
  const generatedHeader = ERRORS_HEADER.test(file.getFullText());
  const byName = new Map(
    declarations.map((declaration) => [declaration.name, declaration]),
  );
  const replaced = new Set<string>();
  for (const declaration of file.getClasses()) {
    const name = declaration.getName();
    const next = name === undefined ? undefined : byName.get(name);
    if (next === undefined) continue;
    replaced.add(next.name);
    declaration.replaceWithText(declared(next));
  }
  const added = declarations.filter(({ name }) => !replaced.has(name));
  if (added.length > 0) {
    file.addStatements(`\n${added.map(declared).join("\n\n")}`);
  }
  // The types the generated error files exported: kept, with the declared
  // codes, while another file imports them.
  const alias = file.getTypeAlias("ErrorCode");
  const type = alias?.getTypeNode();
  if (
    alias !== undefined &&
    type !== undefined &&
    (Node.isUnionTypeNode(type) ? type.getTypeNodes() : [type]).every(
      (member) =>
        Node.isLiteralTypeNode(member) &&
        Node.isStringLiteral(member.getLiteral()),
    )
  ) {
    if (importedTypes.has("ErrorCode") || importedTypes.has("ReducerError")) {
      alias.setType(errorCodeTypeText(declarations));
    } else {
      alias.remove();
    }
  }
  const reducerError = file.getInterface("ReducerError");
  if (
    reducerError !== undefined &&
    !importedTypes.has("ReducerError") &&
    reducerError
      .getMembers()
      .map((member) => member.getText())
      .join() === "errorCode: ErrorCode;"
  ) {
    reducerError.remove();
  }
  const fromModel = file
    .getImportDeclarations()
    .find(
      (declaration) =>
        declaration.getModuleSpecifierValue() === "document-model" &&
        !declaration.isTypeOnly(),
    );
  if (fromModel === undefined) {
    file.insertImportDeclaration(0, {
      moduleSpecifier: "document-model",
      namedImports: ["ph"],
    });
  } else if (
    !fromModel.getNamedImports().some((named) => named.getName() === "ph")
  ) {
    fromModel.addNamedImport("ph");
  }
  const text = file.getFullText();
  return generatedHeader ? `${header}${text.replace(ERRORS_HEADER, "")}` : text;
}

/**
 * @experimental Rewrites the record-form operation errors of the model in
 * `<documentModelsDir>/<dirName>/`, a model written with
 * `defineDocumentModel`, to `ph.error` declarations that each operation
 * lists, in the errors.ts beside each version's definition. Stored names,
 * codes, descriptions and error ids stay the same; what a declaration cannot
 * express is refused before any file changes. A model with no record-form
 * errors is unchanged. `files` holds the project's source files by
 * project-relative path; nothing is read from or written to disk.
 */
export async function migrateRecordFormErrors(options: {
  readonly documentModelsDir: string;
  readonly dirName: string;
  readonly files: ReadonlyMap<string, string>;
}): Promise<RecordFormErrorsMigration> {
  const input = migrationInput(options);
  const root = `${input.modelsDir}/${input.dirName}`;
  const project = migrationProject(input);
  const refusals: DocumentModelMigrationRefusal[] = [];
  const records: RecordOperation[] = [];
  /** The fallback model of each version directory, read once. */
  const fallbacks = new Map<string, CallExpression | undefined>();
  const typeOf = (model: ModelVersion) => model.documentType ?? input.dirName;
  const labelOf = (model: ModelVersion) =>
    `Version ${model.version} of ${typeOf(model)}`;
  for (const path of input.files.keys()) {
    if (
      !path.startsWith(`${root}/`) ||
      !/\.tsx?$/.test(path) ||
      isTestFile(path)
    )
      continue;
    if (!input.files.get(path)!.includes("errors")) continue;
    const file = sourceFile(project, input, path);
    for (const member of heldRecords(file)) {
      refusals.push({
        file: path,
        line: member.getStartLineNumber(),
        reason: `${path} declares the operation errors of an operation as a record held elsewhere, so ph migrate cannot rewrite it.`,
        repair:
          "Write the record inline in the operation, as `errors: { Key: { code } }`, then migrate again.",
      });
    }
    for (const member of recordMembers(file)) {
      const config = member.getParentOrThrow() as ObjectLiteralExpression;
      const operation = operationOf(config);
      const moduleCall = moduleCallOf(config);
      const model =
        moduleCall === undefined
          ? undefined
          : modelVersionOf(moduleCall, () => {
              // Keyed by the first directory under the model: v<N>.
              const dir = path.slice(root.length + 1).split("/")[0];
              if (!fallbacks.has(dir)) {
                fallbacks.set(
                  dir,
                  versionDirectoryDefinition(project, input, root, path),
                );
              }
              return fallbacks.get(dir);
            });
      if (operation === undefined || moduleCall === undefined) {
        refusals.push({
          file: path,
          line: member.getStartLineNumber(),
          reason: `${path} declares record-form operation errors outside an operation of \`model.module("name", { ... })\`, so ph migrate cannot tell which operation they belong to.`,
          repair:
            "Declare the errors in an operation of a module, then migrate again.",
        });
        continue;
      }
      if (model === undefined) {
        refusals.push({
          file: path,
          line: member.getStartLineNumber(),
          reason: `${path} declares record-form operation errors in a module whose defineDocumentModel call, or its version, ph migrate cannot read.`,
          repair:
            "Declare the module on a model defined with defineDocumentModel in the model's directory, with its version as a number, then migrate again.",
        });
        continue;
      }
      const module = (
        moduleCall.getArguments()[0] as StringLiteral
      ).getLiteralValue();
      const errors = readRecord(
        path,
        member,
        labelOf(model),
        operation,
        refusals,
      );
      records.push({ model, module, operation, file, path, member, errors });
    }
  }
  if (records.length === 0 && refusals.length === 0) {
    return { kind: "unchanged", dirName: input.dirName };
  }

  const models = new Map<number, ModelVersion>();
  /** Each further definition of a version, refused once. */
  const redefinitions = new Set<string>();
  for (const { model, path } of records) {
    const known = models.get(model.version);
    if (known === undefined) models.set(model.version, model);
    else if (
      known.definitionPath !== model.definitionPath &&
      !redefinitions.has(model.definitionPath)
    ) {
      redefinitions.add(model.definitionPath);
      refusals.push({
        file: path,
        reason: `${labelOf(model)} is defined twice, in ${known.definitionPath} and ${model.definitionPath}, so ph migrate cannot tell where its errors.ts goes.`,
        repair: "Define each version once, then migrate again.",
      });
    }
  }
  const versions = [...models.keys()].sort((a, b) => a - b);
  for (const [index, version] of versions.entries()) {
    const model = models.get(version)!;
    const other = versions
      .slice(0, index)
      .map((earlier) => models.get(earlier)!)
      .find(({ errorsPath }) => errorsPath === model.errorsPath);
    if (other !== undefined) {
      refusals.push({
        file: model.definitionPath,
        reason: `Versions ${other.version} and ${version} of ${typeOf(model)} are defined in one directory, and ph migrate writes each version's errors to the errors.ts beside its definition.`,
        repair:
          "Define each version in its own v<N> directory, then migrate again.",
      });
    }
  }
  const declaredAt = new Map<string, RecordOperation>();
  for (const record of records) {
    const { model, module, operation, path, member } = record;
    const key = `${model.version}\0${operationKey(module, operation)}`;
    const first = declaredAt.get(key);
    if (first === undefined) {
      declaredAt.set(key, record);
      continue;
    }
    refusals.push({
      file: path,
      line: member.getStartLineNumber(),
      reason: `${labelOf(model)}: ${operation} of module ${module} is declared twice, here and at ${first.path}:${first.member.getStartLineNumber()}, so ph migrate cannot tell which errors the operation has.`,
      repair:
        "Remove or rename the declaration the version does not use, then migrate again.",
    });
  }
  const notes: string[] = [];
  const plans = new Map<
    number,
    {
      errors: VersionErrors;
      declarations: readonly ErrorDeclaration[];
      errorsPath: string;
      typed: ReadonlySet<string>;
    }
  >();
  for (const version of versions) {
    const model = models.get(version)!;
    const of = labelOf(model);
    const documentType = typeOf(model);
    const errorsPath = model.errorsPath;
    const shown = errorsPath.slice(root.length + 1);
    if (model.documentType === undefined) {
      refusals.push({
        file: model.definitionPath,
        reason: `${of}: ph migrate cannot read the document type its defineDocumentModel declares, so it cannot load the model to check the rewrite.`,
        repair:
          "Write the id of defineDocumentModel as a string, or as a const that holds one, then migrate again.",
      });
    }
    const inVersion = records.filter(
      (record) => record.model.version === version,
    );
    const modules = new Map<
      string,
      { name: string; errors: DeclaredError[] }[]
    >();
    for (const record of inVersion) {
      const operations = modules.get(record.module) ?? [];
      operations.push({ name: record.operation, errors: [...record.errors] });
      modules.set(record.module, operations);
    }
    const planned = versionErrors(
      [...modules].map(([name, operations]) => ({ name, operations })),
      { documentType, version, form: "record" },
    );
    refusals.push(...planned.refusals);

    const errorsFile = input.files.has(errorsPath)
      ? sourceFile(project, input, errorsPath)
      : undefined;
    const classes = plainClasses(errorsFile);
    const declared = new Set(
      planned.errors.declarations.map(({ name }) => name),
    );
    const unlisted: ErrorDeclaration[] = [];
    for (const [name, code] of classes) {
      if (declared.has(name)) continue;
      const declaration = unlistedDeclaration(name, code, {
        file: errorsPath,
        of,
        found: `a class in ${shown}`,
        source: "that class",
      });
      if (isRefusal(declaration)) refusals.push(declaration);
      else {
        unlisted.push(declaration);
        notes.push(
          `${of}: ${name} in ${shown} is listed by no operation. It is now a ph.error declaration with its code ${declaration.code}; list it on the operations that throw it.`,
        );
      }
    }
    const declarations = [...planned.errors.declarations, ...unlisted];
    // A class is replaced, and a type can share the declaration's name.
    const bindings =
      errorsFile === undefined ? undefined : topLevelBindings(errorsFile);
    for (const { name } of declarations) {
      const binding = bindings
        ?.get(name)
        ?.find(
          (statement) =>
            !Node.isClassDeclaration(statement) &&
            !Node.isInterfaceDeclaration(statement) &&
            !Node.isTypeAliasDeclaration(statement),
        );
      if (binding === undefined) continue;
      if (declaresError(binding, name)) {
        refusals.push({
          file: errorsPath,
          line: binding.getStartLineNumber(),
          reason: `${of}: ${shown} already declares ${name} with ph.error, and an operation still declares it in a record.`,
          repair: `Rewrite each record that declares ${name} as a list by hand, with ${name} in it, then migrate again.`,
        });
        continue;
      }
      refusals.push({
        file: errorsPath,
        line: binding.getStartLineNumber(),
        reason: `${of}: ${shown} binds ${name} to something other than an error class, and ph migrate must declare the error ${name} there.`,
        repair: `Remove or rename that ${name} in ${shown}, then migrate again. ph migrate then declares ${name} there with the code and description the operations give it.`,
      });
    }
    const changed = declarations.flatMap(({ name, code }) => {
      const before = classes.get(name);
      return before === undefined || before === code
        ? []
        : [`${name} ${literal(before)} → ${literal(code)}`];
    });
    if (changed.length > 0) {
      notes.push(
        `${of}: rejections now report the codes the operations declare, where the classes in ${shown} reported others: ${changed.join(", ")}.`,
      );
    }
    // A replaced class was a type too. An interface that merged with it
    // stays that type.
    const classNames = new Set(
      errorsFile?.getClasses().map((declaration) => declaration.getName()),
    );
    const typed = typeUses(input, project, {
      declared: new Set(declarations.map(({ name }) => name)),
      scanned: () => true,
      isErrorClass: (target, name) =>
        target === errorsPath && classNames.has(name),
      own: errorsPath,
    });
    for (const name of typed) {
      if (
        bindings
          ?.get(name)
          ?.some(
            (statement) =>
              Node.isInterfaceDeclaration(statement) ||
              Node.isTypeAliasDeclaration(statement),
          )
      ) {
        typed.delete(name);
      }
    }
    plans.set(version, {
      errors: planned.errors,
      declarations,
      errorsPath,
      typed,
    });

    // A listed name must be the declaration from errors.ts wherever a module
    // names it.
    for (const record of inVersion) {
      const imported = valueImportsFrom(
        input,
        record.file,
        record.path,
        (target) => target === errorsPath,
      );
      // An exported name binds nothing the import would clash with.
      const moduleBindings = topLevelBindings(record.file);
      const bound = (name: string) =>
        moduleBindings
          .get(name)
          ?.some((statement) => !Node.isExportDeclaration(statement)) === true;
      const typeOnly = new Set(
        resolvedImportBindings(input, record.file, record.path)
          .filter(
            (binding) => binding.target === errorsPath && binding.isTypeOnly,
          )
          .map((binding) => binding.local.getText()),
      );
      for (const { name } of planned.errors.entries.get(
        operationKey(record.module, record.operation),
      ) ?? []) {
        if (typeOnly.has(name)) {
          refusals.push({
            file: record.path,
            line: record.member.getStartLineNumber(),
            reason: `${of}: ${record.path} imports ${name} from ${shown} as a type only, and an operation of the list form names its value.`,
            repair: `Import ${name} without \`type\`, then migrate again.`,
          });
        } else if (!imported.has(name) && bound(name)) {
          refusals.push({
            file: record.path,
            line: record.member.getStartLineNumber(),
            reason: `${of}: ${record.path} binds ${name} to something other than its class in ${shown}, which an operation of the list form must name.`,
            repair: `Move the ${name} class into ${shown} and import it from there, then migrate again.`,
          });
        }
      }
    }
  }
  if (refusals.length > 0) {
    return { kind: "refused", dirName: input.dirName, refusals };
  }

  // Each file is rewritten once, so the names its operations list are
  // imported once, even before errors.ts exists to resolve an import against.
  const byFile = new Map<string, RecordOperation[]>();
  for (const record of records) {
    byFile.set(record.path, [...(byFile.get(record.path) ?? []), record]);
  }
  const after = new Map<string, string>();
  const placeheld = new Map<string, string>();
  const recorded = new Map<string, readonly RecordedError[]>();
  for (const [path, inFile] of byFile) {
    const { file, model } = inFile[0];
    placeheld.set(path, withPlaceholders(file, inFile, recorded));
    const plan = plans.get(model.version)!;
    const imported = valueImportsFrom(
      input,
      file,
      path,
      (target) => target === plan.errorsPath,
    );
    const missing = new Set<string>();
    for (const record of inFile) {
      const entries =
        plan.errors.entries.get(
          operationKey(record.module, record.operation),
        ) ?? [];
      record.member.setInitializer(
        entriesText(entries, (name) => imported.get(name) ?? name),
      );
      for (const { name } of entries) {
        if (!imported.has(name)) missing.add(name);
      }
    }
    if (missing.size > 0) {
      const existing = file
        .getImportDeclarations()
        .find(
          (declaration) =>
            !declaration.isTypeOnly() &&
            declaration.getNamespaceImport() === undefined &&
            resolveSpecifier(
              input.files,
              input,
              path,
              declaration.getModuleSpecifierValue(),
            ) === plan.errorsPath,
        );
      if (existing === undefined) {
        file.insertImportDeclaration(file.getImportDeclarations().length, {
          moduleSpecifier: specifierFor(path, plan.errorsPath, "./x.js"),
          namedImports: [...missing],
        });
      } else {
        existing.addNamedImports([...missing]);
      }
    }
    after.set(path, file.getFullText());
  }
  for (const version of versions) {
    const plan = plans.get(version)!;
    const errorsFile = input.files.has(plan.errorsPath)
      ? sourceFile(project, input, plan.errorsPath)
      : undefined;
    after.set(
      plan.errorsPath,
      rewriteErrorsFile(
        errorsFile,
        typeOf(models.get(version)!),
        version,
        plan.declarations,
        importedFrom(input, project, plan.errorsPath),
        plan.typed,
      ),
    );
  }

  const declaredNames = new Set(
    [...plans.values()].flatMap(({ declarations }) =>
      declarations.map(({ name }) => name),
    ),
  );
  notes.push(
    ...instanceofNotes(
      input,
      project,
      (path) => !path.startsWith(`${root}/`),
      (target, name) =>
        target.startsWith(`${root}/`) && declaredNames.has(name),
    ),
  );

  const formatOptions = formatOptionsOf(options.files);
  const files: DocumentModelMigrationFile[] = [];
  for (const [path, next] of after) {
    const before = options.files.get(path) ?? null;
    const name = posix.basename(path);
    const formatted =
      before === null ||
      (CODE_FILE.test(path) &&
        (await formatFileText(name, before, formatOptions)) === before)
        ? await formatFileText(name, next, formatOptions)
        : next;
    if (formatted !== before) files.push({ path, before, after: formatted });
  }
  return {
    kind: "converted",
    dirName: input.dirName,
    documentType: typeOf(models.get(versions.at(-1)!)!),
    versions,
    files,
    placeheld,
    recorded,
    notes,
  };
}

/**
 * The text of `file` with a list of one placeholder error in place of each
 * record, whose errors are added to `recorded`. An operation of the loaded
 * model then tells which record it came from, whichever versions share it.
 */
function withPlaceholders(
  file: SourceFile,
  records: readonly RecordOperation[],
  recorded: Map<string, readonly RecordedError[]>,
): string {
  // A version can list errors of several files, also of another model's.
  const owner = createHash("sha256").update(records[0].path).digest();
  let text = "";
  let end = 0;
  const whole = file.getFullText();
  for (const [index, { member, errors }] of records.entries()) {
    const name = `Recorded${owner.readUIntBE(0, 6)}X${index}`;
    recorded.set(name, errors);
    const record = recordOf(member);
    text += `${whole.slice(end, record.getStart())}[placeholderPh.error("${name}")]`;
    end = record.getEnd();
  }
  return `${text}${whole.slice(end)}\nimport { ph as placeholderPh } from "document-model";\n`;
}

/** The names any other file imports from `target`. */
function importedFrom(
  input: Input,
  project: Project,
  target: string,
): Set<string> {
  const names = new Set<string>();
  const base = posix.basename(target, ".ts");
  for (const [path, text] of input.files) {
    if (path === target || !CODE_FILE.test(path) || !text.includes(base))
      continue;
    for (const declaration of sourceFile(
      project,
      input,
      path,
    ).getImportDeclarations()) {
      if (
        resolveSpecifier(
          input.files,
          input,
          path,
          declaration.getModuleSpecifierValue(),
        ) === target
      ) {
        for (const named of declaration.getNamedImports())
          names.add(named.getName());
      }
    }
  }
  return names;
}
