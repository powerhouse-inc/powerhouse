/**
 * Operation errors as `ph.error` declarations: the rules the legacy model
 * conversion and the record-form rewrite share. They serve exactly what the
 * model declares and refuse what a declaration cannot express.
 */
import {
  operationErrorIdentity,
  type OperationErrorListing,
} from "@powerhousedao/shared/document-model";
import { pascalCase } from "change-case";
import { deriveErrorCode, isScreamingSnakeCase } from "document-model/tooling";
import {
  type ClassDeclaration,
  Node,
  type Project,
  type SourceFile,
  SyntaxKind,
  type ts,
} from "ts-morph";
import { importBindings } from "../migration-ast.js";
import {
  CODE_FILE,
  type DocumentModelMigrationRefusal,
  type Input,
  literal,
  Refused,
  sourceFile,
  unwrapExpression,
} from "./context.js";
import { resolveSpecifier } from "./imports.js";
import type { StoredError } from "./stored-model.js";

/** An error as an operation declares it, and where. */
export type DeclaredError = StoredError & {
  readonly file: string;
  readonly line?: number;
};

export type ErrorModules = readonly {
  readonly name: string;
  readonly operations: readonly {
    readonly name: string;
    readonly errors: readonly DeclaredError[];
  }[];
}[];

/** One `ph.error` declaration. */
export type ErrorDeclaration = {
  readonly name: string;
  readonly code: string;
  readonly description: string | null;
  readonly template: string | null;
};

/** One entry of an operation's `errors` list: the declaration, or its `describe` listing. */
export type ErrorEntry = {
  readonly name: string;
  readonly description?: string;
};

export type VersionErrors = {
  /** One per name, in the order the operations first list them. */
  readonly declarations: readonly ErrorDeclaration[];
  /** Each operation's entries, by {@link operationKey}. */
  readonly entries: ReadonlyMap<string, readonly ErrorEntry[]>;
};

/** A generated error file of a legacy version: `v<N>/gen/<module>/error.ts`. */
export const GENERATED_ERROR_FILE = /\/gen\/[^/]+\/error\.ts$/;

/** The `errorCode` an error class reports, when it is a string literal. */
export function reportedErrorCode(
  declaration: ClassDeclaration,
): string | undefined {
  const initializer = declaration.getProperty("errorCode")?.getInitializer();
  const value =
    initializer === undefined ? undefined : unwrapExpression(initializer);
  return value !== undefined && Node.isStringLiteral(value)
    ? value.getLiteralValue()
    : undefined;
}

export const operationKey = (module: string, operation: string) =>
  `${module}\0${operation}`;

/**
 * Who reads a refusal: the author of a stored model edits it in the document
 * model editor; the author of a record form edits the record.
 */
export type ErrorsForm = "stored" | "record";

export type ErrorsLabel = {
  readonly documentType: string;
  readonly version: number;
  readonly form: ErrorsForm;
};

const operations = (names: readonly string[]) =>
  `${names.length === 1 ? "operation" : "operations"} ${[...new Set(names)].join(", ")}`;

/** An operation's listing of an error, with the declaration it comes from. */
export type DeclaredListing = OperationErrorListing & {
  readonly error: DeclaredError;
};

/**
 * Each operation's listing of each named error, in order, with the identity
 * a reducer reports for it. Nameless operations and errors are left out, as
 * `listOperationErrors` leaves them out.
 */
export function declaredListings(modules: ErrorModules): DeclaredListing[] {
  return modules.flatMap((module) =>
    module.operations.flatMap((operation) => {
      if (operation.name === "") return [];
      return operation.errors.flatMap((error) => {
        const identity = operationErrorIdentity({
          name: error.name,
          code: error.code ?? null,
        });
        if (identity === undefined) return [];
        return [
          {
            module: module.name,
            operation: operation.name,
            ...identity,
            description: error.description || null,
            template: error.template || null,
            error,
          },
        ];
      });
    }),
  );
}

/**
 * The description a declaration carries: the one every listing has, or one
 * more than half of them have. A listing without one cannot differ from a
 * declaration that has one, so then the declaration has none.
 */
function declaredDescription(
  descriptions: readonly (string | null)[],
): string | null {
  const counts = new Map<string | null, number>();
  for (const description of descriptions) {
    counts.set(description, (counts.get(description) ?? 0) + 1);
  }
  const majority = [...counts].find(
    ([, count]) => count * 2 > descriptions.length,
  )?.[0];
  if (majority === undefined || majority === null) return null;
  return counts.has(null) ? null : majority;
}

/**
 * Groups the errors of one model version by name into `ph.error`
 * declarations, and returns every refusal: a name that is not PascalCase or
 * has whitespace around its code, a code that is not SCREAMING_SNAKE_CASE,
 * and a name with several codes or templates. Descriptions never refuse.
 */
export function versionErrors(
  modules: ErrorModules,
  label: ErrorsLabel,
): {
  readonly errors: VersionErrors;
  readonly refusals: readonly DocumentModelMigrationRefusal[];
} {
  const of = `Version ${label.version} of ${label.documentType}`;
  const refusals: DocumentModelMigrationRefusal[] = [];
  const at = (error: DeclaredError) => ({
    file: error.file,
    ...(error.line !== undefined && { line: error.line }),
  });
  for (const module of modules) {
    for (const operation of module.operations) {
      if (operation.name === "") continue;
      for (const error of operation.errors) {
        const name = pascalCase(error.name);
        if (name === "") {
          refusals.push({
            ...at(error),
            reason: `${of}: an error of ${operation.name} has no name.`,
            repair:
              label.form === "stored"
                ? "Name the error in the document model editor, then migrate again."
                : "Name the error, then migrate again.",
          });
          continue;
        }
        if (name !== error.name) {
          refusals.push({
            ...at(error),
            reason: `${of}: ${operation.name} declares the error ${literal(error.name)}, and a ph.error name is PascalCase, so the stored name and the error's id would change.`,
            repair: `Rename the error to ${name} in the model, then migrate again.`,
          });
        }
        if (
          typeof error.code === "string" &&
          error.code !== error.code.trim()
        ) {
          refusals.push({
            ...at(error),
            reason: `${of}: ${operation.name} declares error ${name} with the code ${literal(error.code)}, which has whitespace around it.`,
            repair:
              "Remove the whitespace around the code in the model, then migrate again.",
          });
        }
      }
    }
  }
  const listings = declaredListings(modules);
  const byName = new Map<string, DeclaredListing[]>();
  for (const listing of listings) {
    byName.set(listing.name, [...(byName.get(listing.name) ?? []), listing]);
  }

  const declarations: ErrorDeclaration[] = [];
  for (const [name, group] of byName) {
    const byCode = new Map<string, typeof group>();
    for (const listing of group) {
      byCode.set(listing.code, [...(byCode.get(listing.code) ?? []), listing]);
    }
    for (const [code, items] of byCode) {
      if (isScreamingSnakeCase(code)) continue;
      const declared = items.map(({ operation }) => operation);
      refusals.push({
        ...at(items[0].error),
        reason: `${of}: ${operations(declared)} ${declared.length === 1 ? "declares" : "declare"} error ${name} with the code ${literal(code)}, which is not SCREAMING_SNAKE_CASE.`,
        repair:
          label.form === "stored"
            ? `Set the code to SCREAMING_SNAKE_CASE in the model, such as ${literal(deriveErrorCode(name))}, then migrate again.`
            : `Set code: ${literal(deriveErrorCode(name))} (or another SCREAMING_SNAKE_CASE code) on ${name} in each operation that declares it, then migrate again. Rejections then report that code instead of ${literal(code)}.`,
      });
    }
    if (byCode.size > 1) {
      refusals.push({
        ...at(group[0].error),
        reason: `${of}: error ${name} has ${byCode.size} codes, ${[...byCode]
          .map(
            ([code, items]) =>
              `${literal(code)} in ${operations(items.map(({ operation }) => operation))}`,
          )
          .join(
            "; ",
          )}. A ph.error declaration has one code, and an error name is one error per model version.`,
        repair: `Give ${name} one code in every operation, or split it into errors with their own names, then migrate again.`,
      });
    }
    const templates = new Set(group.map(({ template }) => template));
    if (templates.size > 1) {
      refusals.push({
        ...at(group[0].error),
        reason: `${of}: error ${name} has ${templates.size} templates, ${[
          ...templates,
        ]
          .map((template) =>
            template === null ? "no template" : literal(template),
          )
          .join(", ")}. A ph.error declaration has one template.`,
        repair: `Give ${name} one template in every operation, or split it into errors with their own names, then migrate again.`,
      });
    }
    const description = declaredDescription(
      group.map(({ description }) => description),
    );
    const first = group[0];
    declarations.push({
      name,
      code: first.code,
      description,
      template: first.template,
    });
  }
  // Each operation lists its errors in the stored order, which the stored
  // specification keeps.
  const declared = new Map(declarations.map((d) => [d.name, d.description]));
  const entries = new Map<string, ErrorEntry[]>();
  for (const listing of listings) {
    const key = operationKey(listing.module, listing.operation);
    entries.set(key, [
      ...(entries.get(key) ?? []),
      listing.description === declared.get(listing.name) ||
      listing.description === null
        ? { name: listing.name }
        : { name: listing.name, description: listing.description },
    ]);
  }
  return { errors: { declarations, entries }, refusals };
}

/** The comment at the top of v<N>/errors.ts. */
export const errorsFileHeader = (documentType: string, version: number) =>
  `/**\n * The operation errors of version ${version} of ${documentType}.\n * Each operation lists the errors it throws.\n */\n`;

/** Throws every refusal at once, so one run reports all of a model's. */
export function refuseAll(
  refusals: readonly DocumentModelMigrationRefusal[],
): void {
  if (refusals.length > 0) throw new Refused(refusals);
}

/**
 * `export const X = ph.error("X", { … });`, writing `code` only when it
 * differs from the derived one. With `typed`, `export type X` follows it,
 * for code that names the error class as a type.
 */
export function declarationText(
  declaration: ErrorDeclaration,
  typed = false,
): string {
  const options = [
    declaration.code !== deriveErrorCode(declaration.name) &&
      `code: ${literal(declaration.code)}`,
    declaration.description !== null &&
      `description: ${literal(declaration.description)}`,
    declaration.template !== null &&
      `template: ${literal(declaration.template)}`,
  ].filter(Boolean);
  const { name } = declaration;
  return `export const ${name} = ph.error(${literal(name)}${
    options.length === 0 ? "" : `, { ${options.join(", ")} }`
  });${typed ? `\nexport type ${name} = InstanceType<typeof ${name}>;` : ""}`;
}

/** An operation's `errors` list, naming each declaration by its local binding. */
export function entriesText(
  entries: readonly ErrorEntry[],
  local: (name: string) => string = (name) => name,
): string {
  return `[${entries
    .map(({ name, description }) =>
      description === undefined
        ? local(name)
        : `${local(name)}.describe(${literal(description)})`,
    )
    .join(", ")}]`;
}

/** The `ErrorCode` union the generated error files exported, of the declared codes. */
export function errorCodeTypeText(
  declarations: readonly ErrorDeclaration[],
): string {
  const codes = [...new Set(declarations.map(({ code }) => literal(code)))];
  return codes.length === 0 ? "string" : codes.join(" | ");
}

/**
 * A declaration for an error class no operation lists. `found` says where
 * the class is, after its name; `source` is what gives the class its code.
 * The code must be one a `ph.error` declaration can have.
 */
export function unlistedDeclaration(
  name: string,
  code: string | undefined,
  refusal: Omit<DocumentModelMigrationRefusal, "reason" | "repair"> & {
    readonly of: string;
    readonly found: string;
    readonly source: string;
  },
): ErrorDeclaration | DocumentModelMigrationRefusal {
  if (code !== undefined && isScreamingSnakeCase(code)) {
    return { name, code, description: null, template: null };
  }
  const { of, found, source, ...at } = refusal;
  return {
    ...at,
    reason:
      code === undefined
        ? `${of}: no operation declares ${name}, ${found}, and ${source} declares no code for it.`
        : `${of}: no operation declares ${name}, ${found}, and ${source} gives it the code ${literal(code)}, which is not SCREAMING_SNAKE_CASE.`,
    repair: `Declare ${name} with a SCREAMING_SNAKE_CASE code on the operations that throw it, or remove ${name} if nothing throws it, then migrate again.`,
  };
}

export const isRefusal = (
  value: ErrorDeclaration | DocumentModelMigrationRefusal,
): value is DocumentModelMigrationRefusal => "reason" in value;

/** An import binding of a file, with the input file its module resolves to. */
export type ResolvedImportBinding = ReturnType<
  typeof importBindings
>[number] & {
  readonly target: string;
};

/** The import bindings of `file`, at `path`, whose modules resolve to input files. */
export function resolvedImportBindings(
  input: Input,
  file: SourceFile,
  path: string,
): ResolvedImportBinding[] {
  return file.getImportDeclarations().flatMap((declaration) => {
    const target = resolveSpecifier(
      input.files,
      input,
      path,
      declaration.getModuleSpecifierValue(),
    );
    return target === undefined
      ? []
      : importBindings(declaration).map((binding) => ({ ...binding, target }));
  });
}

/**
 * A note for each `instanceof` check, in a file `outside` the model, against
 * an error class the file imports from where `isErrorClass` says. The
 * migration does not rewrite them.
 */
export function instanceofNotes(
  input: Input,
  project: Project,
  outside: (path: string) => boolean,
  isErrorClass: (target: string, name: string) => boolean,
): string[] {
  const notes: string[] = [];
  for (const [path, text] of input.files) {
    if (
      !CODE_FILE.test(path) ||
      !outside(path) ||
      !text.includes("instanceof")
    ) {
      continue;
    }
    const file = sourceFile(project, input, path);
    const classes = new Map<string, string>();
    for (const { local, imported, target } of resolvedImportBindings(
      input,
      file,
      path,
    )) {
      if (isErrorClass(target, imported)) {
        classes.set(local.getText(), imported);
      }
    }
    if (classes.size === 0) continue;
    for (const check of file.getDescendantsOfKind(
      SyntaxKind.BinaryExpression,
    )) {
      const right = check.getRight();
      const name = Node.isIdentifier(right)
        ? classes.get(right.getText())
        : undefined;
      if (
        name === undefined ||
        check.getOperatorToken().getKind() !== SyntaxKind.InstanceOfKeyword
      ) {
        continue;
      }
      notes.push(
        `${path}:${check.getStartLineNumber()} uses instanceof ${name}, which matches only an instance thrown in the same process. To recognize a rejection, use ${name}.is(value).`,
      );
    }
  }
  return notes;
}

/**
 * The names `file`, at `path`, imports as values from the modules `isTarget`
 * accepts: imported name → local name.
 */
export function valueImportsFrom(
  input: Input,
  file: SourceFile,
  path: string,
  isTarget: (target: string) => boolean,
): Map<string, string> {
  const imported = new Map<string, string>();
  for (const binding of resolvedImportBindings(input, file, path)) {
    if (isTarget(binding.target) && !binding.isTypeOnly) {
      imported.set(binding.imported, binding.local.getText());
    }
  }
  return imported;
}

/**
 * The names a file's type positions give: a type reference, which covers
 * generic arguments and `satisfies`, and an `implements` or interface
 * `extends` clause. `typeof X` reads the value, so it is left out.
 */
function typePositionNames(file: SourceFile): Node[] {
  return [
    ...file
      .getDescendantsOfKind(SyntaxKind.TypeReference)
      .map((reference) => reference.getTypeName()),
    ...file
      .getDescendantsOfKind(SyntaxKind.ExpressionWithTypeArguments)
      .filter((heritage) => {
        const clause = heritage.getParent();
        return (
          Node.isHeritageClause(clause) &&
          (clause.getToken() === SyntaxKind.ImplementsKeyword ||
            Node.isInterfaceDeclaration(clause.getParent()))
        );
      })
      .map((heritage) => heritage.getExpression()),
  ];
}

/**
 * The error classes of `declared` some TypeScript file names as a type, as
 * in `(error: Duplicate) => error.message`: through its import, a namespace
 * import included, of a class from a module `isErrorClass` accepts, or, in
 * the file at `own`, through the class itself. A use resolves through the
 * binding, so another symbol of the same name does not count. A `ph.error`
 * declaration is a value only, so each of these names needs a type beside it.
 */
export function typeUses(
  input: Input,
  project: Project,
  options: {
    readonly declared: ReadonlySet<string>;
    readonly scanned: (path: string) => boolean;
    readonly isErrorClass: (target: string, name: string) => boolean;
    readonly own?: string;
  },
): Set<string> {
  const { declared, isErrorClass } = options;
  const used = new Set<string>();
  for (const [path, text] of input.files) {
    if (
      !/\.[cm]?tsx?$/.test(path) ||
      !options.scanned(path) ||
      ![...declared].some((name) => text.includes(name))
    ) {
      continue;
    }
    const file = sourceFile(project, input, path);
    /** The class each binding names, by the binding's symbol. */
    const classes = new Map<ts.Symbol, string>();
    /** The module each namespace import names, by its symbol. */
    const namespaces = new Map<ts.Symbol, string>();
    for (const { local, imported, target } of resolvedImportBindings(
      input,
      file,
      path,
    )) {
      const symbol = local.getSymbol()?.compilerSymbol;
      if (symbol === undefined) continue;
      if (imported === "*") namespaces.set(symbol, target);
      else if (declared.has(imported) && isErrorClass(target, imported)) {
        classes.set(symbol, imported);
      }
    }
    if (path === options.own) {
      for (const declaration of file.getClasses()) {
        const name = declaration.getName();
        const symbol = declaration.getSymbol()?.compilerSymbol;
        if (name !== undefined && symbol !== undefined && declared.has(name)) {
          classes.set(symbol, name);
        }
      }
    }
    if (classes.size === 0 && namespaces.size === 0) continue;
    const symbolOf = (node: Node) => node.getSymbol()?.compilerSymbol;
    for (const entity of typePositionNames(file)) {
      if (Node.isIdentifier(entity)) {
        const symbol = symbolOf(entity);
        const name = symbol === undefined ? undefined : classes.get(symbol);
        if (name !== undefined) used.add(name);
        continue;
      }
      // `errors.Duplicate` through `import * as errors from …`.
      const member = Node.isQualifiedName(entity)
        ? { namespace: entity.getLeft(), name: entity.getRight().getText() }
        : Node.isPropertyAccessExpression(entity)
          ? { namespace: entity.getExpression(), name: entity.getName() }
          : undefined;
      if (member === undefined) continue;
      const symbol = symbolOf(member.namespace);
      const target = symbol === undefined ? undefined : namespaces.get(symbol);
      if (
        target !== undefined &&
        declared.has(member.name) &&
        isErrorClass(target, member.name)
      ) {
        used.add(member.name);
      }
    }
  }
  return used;
}
