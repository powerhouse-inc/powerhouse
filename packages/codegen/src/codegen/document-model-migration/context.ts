/** The result types of a document-model migration, its refusals, and what each version's conversion reads. */
import { camelCase } from "change-case";
import { posix } from "node:path";
import type { FormatConfig } from "oxfmt";
import {
  ModuleKind,
  ModuleResolutionKind,
  Node,
  Project,
  QuoteKind,
  type SourceFile,
  ts,
} from "ts-morph";
import { directEvalCall, importMetaRead } from "../migration-ast.js";
import type { ConvertedErrors } from "./errors-file.js";
import {
  type DeclaredType,
  type StoredModel,
  type StoredModule,
  type StoredSpecification,
} from "./stored-model.js";

/** @experimental Why a document model was not converted, and how to fix it. */
export type DocumentModelMigrationRefusal = {
  /** Project-relative path. */
  readonly file: string;
  /** Absent for a problem in the stored specification, which has no useful line. */
  readonly line?: number;
  readonly reason: string;
  readonly repair: string;
};

/**
 * @experimental A file the conversion changes. `before` is null for a new
 * file and `after` is null for a deleted one.
 */
export type DocumentModelMigrationFile = {
  /** Project-relative path. */
  readonly path: string;
  readonly before: string | null;
  readonly after: string | null;
};

/**
 * @experimental How a file uses a string that may name a module: in an
 * import or export declaration, an `import()`, a `require`, a test runner's
 * mock, or anything else, such as a path passed to `join` or a value in an
 * object.
 */
export type DocumentModelMigrationReferenceKind =
  | "import"
  | "export"
  | "dynamic-import"
  | "require"
  | "mock"
  | "other";

/** @experimental A host-resolved static module reference, using project-relative paths. */
export type DocumentModelMigrationReference = {
  readonly file: string;
  readonly specifier: string;
  /** Existing targets under every static condition, including files outside the source inventory. */
  readonly targets: readonly string[];
  /** Each use of the string in `file`. Without it, every use counts as an import. */
  readonly uses?: readonly {
    readonly kind: DocumentModelMigrationReferenceKind;
    readonly line: number;
  }[];
};

/** @experimental The outcome of converting one schema-first document model. */
export type DocumentModelMigration =
  | {
      readonly kind: "refused";
      readonly dirName: string;
      readonly refusals: readonly DocumentModelMigrationRefusal[];
    }
  | {
      readonly kind: "converted";
      readonly dirName: string;
      readonly documentType: string;
      readonly versions: readonly number[];
      readonly files: readonly DocumentModelMigrationFile[];
      /** Differences a reader of the stored specification can see. */
      readonly notes: readonly string[];
      /** Types renamed off a scalar's name, by version. */
      readonly renamedTypes: readonly {
        readonly version: number;
        readonly from: string;
        readonly to: string;
      }[];
    };

export class Refused extends Error {
  constructor(readonly refusals: readonly DocumentModelMigrationRefusal[]) {
    super(refusals.map(({ reason }) => reason).join("\n"));
  }
}

export function refuse(
  file: string,
  line: number | undefined,
  reason: string,
  repair: string,
): never {
  throw new Refused([
    { file, ...(line !== undefined && { line }), reason, repair },
  ]);
}

export const literal = (value: unknown) => JSON.stringify(value);

/** A file that can import a module: TypeScript or JavaScript, of any module kind. */
export const CODE_FILE = /\.[cm]?[jt]sx?$/;

/** Refuse location- or scope-sensitive code before moving or replacing its source. */
export function checkMovedSource(file: SourceFile, path: string): void {
  const directEval = directEvalCall(file);
  if (directEval !== undefined) {
    refuse(
      path,
      directEval.getStartLineNumber(),
      `${path} calls eval, which can read bindings and arguments changed by migration.`,
      "Replace direct eval with ordinary code before migrating this model.",
    );
  }
  const location = importMetaRead(file);
  if (location !== undefined) {
    refuse(
      path,
      location.getStartLineNumber(),
      `${path} reads import.meta, whose module location changes when the file moves. Relative asset URLs would then name a different location.`,
      "Keep this helper in a file the migration does not move, or pass its asset location explicitly.",
    );
  }
}

/** Where the models live, and the bare specifiers that name that directory. */
export type ModelsLayout = {
  /** Project-relative, such as `document-models`. */
  readonly modelsDir: string;
  /**
   * `document-models`, the tsconfig alias projects declare, and
   * `<package name>/<modelsDir>`, the package's own name for it.
   */
  readonly aliases: readonly string[];
};

export type Input = ModelsLayout & {
  readonly moduleReferences: readonly DocumentModelMigrationReference[];
  readonly files: Map<string, string>;
  readonly dirName: string;
  readonly renameConflictingTypes: boolean;
};

/** What a migration of the model in `<documentModelsDir>/<dirName>/` reads. */
export function migrationInput(options: {
  readonly documentModelsDir: string;
  readonly dirName: string;
  readonly files: ReadonlyMap<string, string>;
  readonly moduleReferences?: readonly DocumentModelMigrationReference[];
  readonly renameConflictingTypes?: boolean;
}): Input {
  const modelsDir = options.documentModelsDir
    .replace(/^\.\//, "")
    .replace(/\/$/, "");
  const packageName = packageNameOf(options.files.get("package.json"));
  return {
    files: new Map(options.files),
    moduleReferences: options.moduleReferences ?? [],
    modelsDir,
    aliases: [
      "document-models",
      ...(packageName === undefined ? [] : [`${packageName}/${modelsDir}`]),
    ],
    dirName: options.dirName,
    renameConflictingTypes: options.renameConflictingTypes ?? false,
  };
}

/**
 * The project's `.oxfmtrc.json`, which `oxfmt --check` reads, or undefined
 * when it has none or it does not parse. oxfmt ignores the keys that are not
 * format options.
 */
export function formatOptionsOf(
  files: ReadonlyMap<string, string>,
): FormatConfig | undefined {
  const text = files.get(".oxfmtrc.json");
  if (text === undefined) return undefined;
  // Like oxfmt, it allows comments and trailing commas.
  const parsed = ts.parseConfigFileTextToJson(".oxfmtrc.json", text);
  const config: unknown = parsed.config;
  return parsed.error === undefined &&
    typeof config === "object" &&
    config !== null &&
    !Array.isArray(config)
    ? (config as FormatConfig)
    : undefined;
}

type TsConfig = {
  compilerOptions?: { verbatimModuleSyntax?: unknown };
  extends?: unknown;
  references?: unknown;
};

/**
 * Whether the tsconfig.json nearest to `file` sets verbatimModuleSyntax,
 * itself or through the configs it extends, or `unknown` when the answer
 * depends on a config this does not follow: one that is not in `files`,
 * such as a package's.
 */
export function verbatimModuleSyntaxOf(
  files: ReadonlyMap<string, string>,
  file: string,
): boolean | "unknown" {
  const read = (path: string) =>
    ts.parseConfigFileTextToJson(path, files.get(path)!).config as
      | TsConfig
      | undefined;
  const seen = new Set<string>();
  /** Undefined when nothing in the chain sets it, so TypeScript's default, off, holds. */
  const setting = (path: string): boolean | "unknown" | undefined => {
    if (!files.has(path)) return "unknown";
    if (seen.has(path)) return undefined;
    seen.add(path);
    const config = read(path);
    const own = config?.compilerOptions?.verbatimModuleSyntax;
    if (typeof own === "boolean") return own;
    // A later config of an `extends` list overrides an earlier one.
    for (const base of [config?.extends].flat().reverse()) {
      if (typeof base !== "string") continue;
      if (!base.startsWith(".")) return "unknown";
      const target = posix.join(posix.dirname(path), base);
      const found = setting(
        target.endsWith(".json") ? target : `${target}.json`,
      );
      if (found !== undefined) return found;
    }
    return undefined;
  };
  for (let at = posix.dirname(file); ; at = posix.dirname(at)) {
    const path = posix.join(at, "tsconfig.json");
    if (files.has(path)) {
      const references = read(path)?.references;
      if (Array.isArray(references) && references.length > 0) {
        // The loader gives matching referenced projects priority. Let TypeScript
        // match files/include/exclude against the converted path, even if it is new.
        const project = new Project({ useInMemoryFileSystem: true });
        const fs = project.getFileSystem();
        for (const [name, text] of files) {
          if (name.endsWith(".json")) fs.writeFileSync(`/${name}`, text);
        }
        fs.writeFileSync(`/${file}`, "");
        for (const reference of references as { path?: string }[]) {
          if (typeof reference?.path !== "string") return "unknown";
          const target = posix.join(at, reference.path);
          const config = target.endsWith(".json")
            ? target
            : posix.join(target, "tsconfig.json");
          if (!files.has(config)) return "unknown";
          const sources = project.addSourceFilesFromTsConfig(`/${config}`);
          if (sources.some((source) => source.getFilePath() === `/${file}`)) {
            return setting(config) ?? false;
          }
        }
      }
      return setting(path) ?? false;
    }
    if (at === "." || at === "/" || at === "") return false;
  }
}

/** The `name` of a package.json, which the package imports itself by. */
function packageNameOf(text: string | undefined): string | undefined {
  if (text === undefined) return undefined;
  try {
    const { name } = JSON.parse(text) as { name?: unknown };
    return typeof name === "string" && name !== "" ? name : undefined;
  } catch {
    return undefined;
  }
}

/** An in-memory project holding the model's TypeScript files, which resolves the models directory's aliases. */
export function migrationProject(input: Input): Project {
  const root = `${input.modelsDir}/${input.dirName}`;
  const project = new Project({
    useInMemoryFileSystem: true,
    manipulationSettings: { quoteKind: QuoteKind.Double },
    compilerOptions: {
      moduleResolution: ModuleResolutionKind.Bundler,
      module: ModuleKind.ESNext,
      baseUrl: "/",
      paths: Object.fromEntries(
        input.aliases.map((alias) => [`${alias}/*`, [`/${input.modelsDir}/*`]]),
      ),
      // Custom code may be JavaScript. Without allowJs it stays out of the
      // program, and reading a symbol inside one of its class bodies throws.
      allowJs: true,
    },
  });
  for (const [path, text] of input.files) {
    if (path.startsWith(`${root}/`) && /\.tsx?$/.test(path)) {
      project.createSourceFile(`/${path}`, text);
    }
  }
  return project;
}

/** Whether `path` is a test or lives in a tests directory, which the model never loads. */
export function isTestFile(path: string): boolean {
  return (
    /(?:^|\/)(?:tests?|__tests__|__mocks__)\//.test(path) ||
    /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(path)
  );
}

/** Whether `identifier` names a property (`a.name`, `{ name: 1 }`) rather than a binding. */
export function isPropertyName(identifier: Node): boolean {
  const parent = identifier.getParent();
  return (
    (Node.isPropertyAccessExpression(parent) &&
      parent.getNameNode() === identifier) ||
    (Node.isPropertyAssignment(parent) && parent.getNameNode() === identifier)
  );
}

export const GENERATED_HEADER =
  /^\/\*\*\n \* WARNING: DO NOT EDIT\n \* This file is auto-generated and updated by codegen\n(?: \*.*\n)*? \*\/\n/;

/** The names `file` exports, by ts-morph's reading of its declarations. */
export function exportedNames(file: SourceFile): Map<string, Node> {
  return new Map(
    [...file.getExportedDeclarations()].map(([name, nodes]) => [
      name,
      nodes[0]!,
    ]),
  );
}

/**
 * The key a stored module is declared under. A `defineDocumentModel` model stores a
 * module under its key, so the key is the stored name where that name can be
 * a key, and its camelCase otherwise.
 */
export function moduleKey(name: string): string {
  return /^[A-Za-z][\w-]*$/.test(name) ? name : camelCase(name);
}

export type ModulePlan = {
  readonly stored: StoredModule;
  readonly key: string;
  readonly pascal: string;
  readonly constName: string;
  /** Project-relative path of the module file. */
  readonly path: string;
  readonly reducerFile: string | undefined;
};

export type VersionContext = {
  readonly input: Input;
  readonly project: Project;
  readonly specification: StoredSpecification;
  readonly version: number;
  readonly dir: string;
  readonly specFile: string;
  readonly model: StoredModel;
  readonly modelPascal: string;
  readonly modelCamel: string;
  readonly types: Map<string, DeclaredType>;
  readonly globalRoot: string;
  readonly localRoot: string | undefined;
  /** Old name to new name, for each type renamed off a scalar's name. */
  readonly renamed: ReadonlyMap<string, string>;
  /** The version's operation errors, as v<N>/errors.ts declares them. */
  readonly errors: ConvertedErrors;
  readonly notes: string[];
};

export function sourceFile(
  project: Project,
  input: Input,
  path: string,
): SourceFile {
  const existing = project.getSourceFile(`/${path}`);
  if (existing !== undefined) return existing;
  const text = input.files.get(path);
  if (text === undefined) {
    refuse(
      path,
      1,
      `${path} does not exist.`,
      "Restore the file, then migrate again. The `ph generate` of the Powerhouse version the project used before the upgrade can write it again from the model's specification.",
    );
  }
  return project.createSourceFile(`/${path}`, text);
}

export function unwrapExpression(node: Node): Node {
  let current = node;
  while (
    Node.isAsExpression(current) ||
    Node.isSatisfiesExpression(current) ||
    Node.isParenthesizedExpression(current) ||
    Node.isTypeAssertion(current) ||
    Node.isNonNullExpression(current)
  ) {
    current = current.getExpression();
  }
  return current;
}
