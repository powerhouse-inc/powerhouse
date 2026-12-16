/** A converted version's operation errors: one `ph.error` declaration per name in v<N>/errors.ts. */
import type { OperationErrorListing } from "@powerhousedao/shared/document-model";
import type { Project } from "ts-morph";
import {
  CODE_FILE,
  type DocumentModelMigrationRefusal,
  type Input,
  literal,
  sourceFile,
} from "./context.js";
import { resolveSpecifier } from "./imports.js";
import {
  declarationText,
  declaredListings,
  type ErrorDeclaration,
  type ErrorModules,
  errorCodeTypeText,
  errorsFileHeader,
  GENERATED_ERROR_FILE,
  instanceofNotes,
  isRefusal,
  reportedErrorCode,
  typeUses,
  unlistedDeclaration,
  versionErrors,
  type VersionErrors,
} from "./operation-errors.js";
import {
  type StoredModule,
  type StoredSpecification,
  storedModelSchema,
} from "./stored-model.js";
import { generatedDocumentModel } from "./stored-specification.js";

/** The types every generated error file exported besides its classes. */
const ERROR_TYPES = ["ErrorCode", "ReducerError"] as const;

export type ConvertedErrors = VersionErrors & {
  /** Classes of the generated error files the project's code imports that no operation declares. */
  readonly unlisted: readonly ErrorDeclaration[];
  /** The types of {@link ERROR_TYPES} some file imports. */
  readonly types: readonly string[];
  /** Every name errors.ts exports. */
  readonly names: ReadonlySet<string>;
  /** The declared names some file uses as a type, which errors.ts also exports as types. */
  readonly typed: ReadonlySet<string>;
};

const declaredErrors = (
  modules: readonly StoredModule[],
  file: string,
): ErrorModules =>
  modules.map((module) => ({
    name: module.name,
    operations: module.operations.map((operation) => ({
      name: operation.name,
      errors: (operation.errors ?? []).map((error) => ({ ...error, file })),
    })),
  }));

/** The listings of `name` in `version` of v<N>/gen/document-model.ts. */
function generatedListings(
  input: Input,
  dir: string,
  version: number,
  name: string,
): OperationErrorListing[] {
  const path = `${dir}/gen/document-model.ts`;
  const text = input.files.get(path);
  if (text === undefined) return [];
  const parsed = storedModelSchema.safeParse(
    generatedDocumentModel(path, text),
  );
  const specification = parsed.data?.specifications.find(
    (candidate) => candidate.version === version,
  );
  if (specification === undefined) return [];
  return declaredListings(declaredErrors(specification.modules, path)).filter(
    (listing) => listing.name === name,
  );
}

/**
 * Plans v<N>/errors.ts: a declaration per stored error name, and one for each
 * class of the generated error files that a file imports but no operation
 * declares (with the code v<N>/gen/document-model.ts gives it). Returns every
 * refusal, and notes for the codes rejections report from now on and for
 * `instanceof` checks outside the model.
 */
export function convertedErrors(args: {
  readonly input: Input;
  readonly project: Project;
  readonly root: string;
  readonly dir: string;
  readonly documentType: string;
  readonly specification: StoredSpecification;
  readonly specFile: string;
}): {
  readonly errors: ConvertedErrors;
  readonly refusals: readonly DocumentModelMigrationRefusal[];
  readonly notes: readonly string[];
} {
  const { input, project, dir, specification } = args;
  const { version } = specification;
  const of = `Version ${version} of ${args.documentType}`;
  const planned = versionErrors(
    declaredErrors(specification.modules, args.specFile),
    { documentType: args.documentType, version, form: "stored" },
  );
  const refusals = [...planned.refusals];
  const notes: string[] = [];
  const declared = new Set(planned.errors.declarations.map(({ name }) => name));

  /** The errorCode each class of the generated error files reported. */
  const reported = new Map<string, string | undefined>();
  for (const path of input.files.keys()) {
    if (!path.startsWith(`${dir}/gen/`) || !GENERATED_ERROR_FILE.test(path)) {
      continue;
    }
    for (const declaration of sourceFile(project, input, path).getClasses()) {
      const name = declaration.getName();
      if (name === undefined || reported.has(name)) continue;
      reported.set(name, reportedErrorCode(declaration));
    }
  }

  const imported = new Set<string>();
  for (const [path, text] of input.files) {
    if (
      !CODE_FILE.test(path) ||
      path.startsWith(`${dir}/gen/`) ||
      !text.includes("error")
    ) {
      continue;
    }
    for (const declaration of sourceFile(
      project,
      input,
      path,
    ).getImportDeclarations()) {
      const target = resolveSpecifier(
        input.files,
        input,
        path,
        declaration.getModuleSpecifierValue(),
      );
      if (
        target === undefined ||
        !target.startsWith(`${dir}/gen/`) ||
        !GENERATED_ERROR_FILE.test(target)
      ) {
        continue;
      }
      for (const named of declaration.getNamedImports()) {
        imported.add(named.getName());
      }
    }
  }

  const unlisted: ErrorDeclaration[] = [];
  for (const name of imported) {
    if (declared.has(name) || !reported.has(name)) continue;
    const source = `v${version}/gen/document-model.ts`;
    const listings = generatedListings(input, dir, version, name);
    const declaration = unlistedDeclaration(name, listings.at(0)?.code, {
      file: `${dir}/gen/document-model.ts`,
      of,
      found:
        "a class of a generated error file that the project's code imports",
      source,
    });
    if (isRefusal(declaration)) {
      refusals.push(declaration);
      continue;
    }
    unlisted.push(declaration);
    const operations = listings.map(({ operation }) => operation).join(", ");
    notes.push(
      `${of}: the project's code imports ${name} from a generated error file, and no operation of the stored model declares it. v${version}/errors.ts declares it with the code ${declaration.code} from ${source}, which lists it on ${operations}; list it on the operations that throw it.`,
    );
  }

  const changed = [...planned.errors.declarations, ...unlisted].flatMap(
    ({ name, code }) => {
      const before = reported.get(name);
      return before === undefined || before === code
        ? []
        : [`${name} ${literal(before)} → ${literal(code)}`];
    },
  );
  if (changed.length > 0) {
    notes.push(
      `${of}: rejections now report the codes the model declares, where the generated error classes reported others: ${changed.join(", ")}.`,
    );
  }
  const isErrorClass = (target: string, name: string) =>
    target.startsWith(`${dir}/gen/`) &&
    GENERATED_ERROR_FILE.test(target) &&
    reported.has(name);
  notes.push(
    ...instanceofNotes(
      input,
      project,
      (path) => !path.startsWith(`${args.root}/`),
      isErrorClass,
    ),
  );
  const names = new Set([...declared, ...unlisted.map(({ name }) => name)]);
  const typed = typeUses(input, project, {
    declared: names,
    scanned: (path) => !path.startsWith(`${dir}/gen/`),
    isErrorClass,
  });

  const types = ERROR_TYPES.filter((name) => imported.has(name));
  return {
    errors: {
      ...planned.errors,
      unlisted,
      types,
      names: new Set([...names, ...types]),
      typed,
    },
    refusals,
    notes,
  };
}

/** The text of v<N>/errors.ts, or undefined when the version has no errors. */
export function errorsFileText(
  documentType: string,
  version: number,
  errors: ConvertedErrors,
): string | undefined {
  const declarations = [...errors.declarations, ...errors.unlisted];
  if (declarations.length === 0 && errors.types.length === 0) {
    return undefined;
  }
  const types =
    errors.types.length === 0
      ? []
      : [
          `export type ErrorCode = ${errorCodeTypeText(declarations)};`,
          ...(errors.types.includes("ReducerError")
            ? ["export interface ReducerError {\n  errorCode: ErrorCode;\n}"]
            : []),
        ];
  return `${errorsFileHeader(documentType, version)}${declarations.length === 0 ? "" : 'import { ph } from "document-model";\n\n'}${[
    ...declarations.map((declaration) =>
      declarationText(declaration, errors.typed.has(declaration.name)),
    ),
    ...types,
  ].join("\n\n")}
`;
}
