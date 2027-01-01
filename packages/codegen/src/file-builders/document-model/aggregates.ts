import {
  generatedPackageEntries,
  updatePackageIndexExports,
} from "./package-index-exports.js";
import {
  DOCUMENT_MODEL_ENTRY_FILES,
  type DefinitionSource,
} from "@powerhousedao/shared/clis/definition-sources";
import {
  assertUnlinkedProjectFile,
  pathWithin,
  realPathThroughExistingParent,
} from "@powerhousedao/shared/clis/real-paths";
import { camelCase, pascalCase } from "change-case";
import { discoverDocumentModelDirectories } from "document-model/tooling";
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import { capitalize, sortBy, unique, uniqueBy } from "remeda";
import {
  documentModelsIndexTemplate,
  documentModelsTemplate,
  upgradeManifestsTemplate,
} from "templates";
import {
  Node,
  Project,
  SyntaxKind,
  VariableDeclarationKind,
  type ExportDeclaration,
  type ImportDeclaration,
  type SourceFile,
  type Statement,
} from "ts-morph";
import { formatSourceFileWithPrettier, getModelBinding } from "utils";
import {
  documentModelImport,
  documentModelsDirOf,
  type DocumentModelsDir,
} from "../../utils/document-models-dir.js";
import { findSelectorProgramExport } from "../../codegen/index-selectors/program-export.js";
import {
  canonicalDocumentModelsDir,
  type DocumentModelInventory,
} from "./document-model-inventory.js";

const ALIAS_PREFIX = "modelSource";
const INDEX_SOURCE = "packageIndexSource";
const BIND_INDEX = "bindGeneratedIndex";
/** `codeFirstSource<N>` is what 6.3 dev releases wrote; read it through 6.3. */
const isModelSourceText = (text: string) =>
  /^(?:codeFirstSource|modelSource)\d+$/.test(text);

// Only accessPath's property reads belong to the generator. An expression
// starting with the same alias can contain work the author needs to keep.
function modelSourceName(node: Node | undefined): string | undefined {
  while (
    Node.isPropertyAccessExpression(node) ||
    Node.isElementAccessExpression(node)
  ) {
    if (node.compilerNode.questionDotToken) return undefined;
    if (Node.isElementAccessExpression(node)) {
      const key = node.getArgumentExpression();
      if (!Node.isStringLiteral(key) && !Node.isNumericLiteral(key))
        return undefined;
    }
    node = node.getExpression();
  }
  return Node.isIdentifier(node) && isModelSourceText(node.getText())
    ? node.getText()
    : undefined;
}

function referencedName(node: Node | undefined): string | undefined {
  return Node.isIdentifier(node) ? node.getText() : modelSourceName(node);
}

function listElements(node: Node | undefined) {
  if (Node.isAsExpression(node)) node = node.getExpression();
  return Node.isArrayLiteralExpression(node) ? node.getElements() : undefined;
}

const INDEX = "index.ts";
const DOCUMENT_MODELS = "document-models.ts";
const UPGRADE_MANIFESTS = "upgrade-manifests.ts";
const AGGREGATES = [INDEX, DOCUMENT_MODELS, UPGRADE_MANIFESTS] as const;
type Aggregate = (typeof AGGREGATES)[number];

/** The re-export some packages added to `document-models/index.ts`; kept where it exists. */
const LEGACY_DOCUMENT_MODELS_EXPORT = "./document-models.js";

/**
 * `ph init` 6.0.0-dev.106 to dev.111 imported each list's element type from
 * the shared package. Later versions import it from `document-model`.
 */
const LEGACY_LIST_TYPES_MODULE = "@powerhousedao/shared/document-model";
const LEGACY_LIST_TYPE: Partial<Record<Aggregate, string>> = {
  [DOCUMENT_MODELS]: "DocumentModelModule",
  [UPGRADE_MANIFESTS]: "UpgradeManifest",
};

function isListTypeImport(
  statement: ImportDeclaration,
  file: Aggregate,
): boolean {
  const listType = LEGACY_LIST_TYPE[file];
  const named = statement.getNamedImports();
  return (
    listType !== undefined &&
    named.length === 1 &&
    (statement.isTypeOnly() || named[0].isTypeOnly()) &&
    named.every(
      (type) =>
        type.getName() === listType && type.getAliasNode() === undefined,
    )
  );
}

export function emittedImportPath(
  fromDir: string,
  projectDir: string,
  specifier: `./${string}`,
): string {
  const emitted = specifier.replace(/\.([mc]?)tsx?$/, ".$1js");
  const path = relative(fromDir, resolve(projectDir, emitted)).replaceAll(
    "\\",
    "/",
  );
  return path.startsWith(".") ? path : `./${path}`;
}

/**
 * Every export path key is a property name string, array positions included,
 * so a key that is not an identifier is read as a string literal. A numeric
 * literal would read another property for "01" or "9007199254740993".
 */
export function accessPath(alias: string, exportPath: readonly string[] = []) {
  return exportPath.reduce(
    (value, key) =>
      /^[A-Za-z_$][\w$]*$/.test(key)
        ? `${value}.${key}`
        : `${value}[${JSON.stringify(key)}]`,
    alias,
  );
}

function currentText(project: Project, path: string): string | undefined {
  const inProject = project.getSourceFile(path);
  if (inProject !== undefined) return inProject.getFullText();
  return existsSync(path) ? readFileSync(path, "utf8") : undefined;
}

function isIndexSourceImport(statement: ImportDeclaration): boolean {
  return (
    statement.getDefaultImport() === undefined &&
    statement.getNamespaceImport()?.getText() === INDEX_SOURCE &&
    /^\.\.\/indexes\/index\.(?:m?js|jsx)$/.test(
      statement.getModuleSpecifierValue(),
    )
  );
}

// Through 6.2.2 the list imports used path.join on the generating host.
function listSpecifier(statement: ImportDeclaration): string {
  const from = statement.getModuleSpecifierValue();
  return from.startsWith("document-models\\")
    ? from.replaceAll("\\", "/")
    : from;
}

// The list files contain named imports from schema-first modules and namespace
// imports from definition sources. Both the import and its use must match.
function aggregateBindings(source: SourceFile, file: Aggregate) {
  const imported = new Set<string>();
  const used = new Set<string>();
  for (const declaration of source.getImportDeclarations()) {
    if (declaration.isTypeOnly()) continue;
    const namespace = declaration.getNamespaceImport();
    if (namespace) imported.add(namespace.getText());
    for (const name of declaration.getNamedImports()) {
      if (!name.isTypeOnly())
        imported.add((name.getAliasNode() ?? name.getNameNode()).getText());
    }
  }
  for (const declaration of source.getVariableDeclarations()) {
    const value = declaration.getInitializer();
    for (const element of file === INDEX
      ? [value]
      : (listElements(value) ?? [])) {
      const name = referencedName(element);
      if (name) used.add(name);
    }
  }
  return { imported, used };
}

function isGeneratedImport(
  statement: ImportDeclaration,
  file: Aggregate,
  used: ReadonlySet<string>,
  schemaFirst: SchemaFirstLinks,
): boolean {
  if (statement.getDefaultImport() || statement.getAttributes()) return false;
  const from = listSpecifier(statement);
  const namespace = statement.getNamespaceImport()?.getText();
  if (from === LEGACY_LIST_TYPES_MODULE || from === "document-model") {
    if (isListTypeImport(statement, file)) return true;
    const names = statement.getNamedImports();
    return (
      file === INDEX &&
      from === "document-model" &&
      !statement.isTypeOnly() &&
      names.length === 1 &&
      !names[0].isTypeOnly() &&
      names[0].getName() === "bindPackageIndex" &&
      names[0].getAliasNode()?.getText() === BIND_INDEX
    );
  }
  if (statement.isTypeOnly()) return false;
  if (file === INDEX && isIndexSourceImport(statement)) return true;
  if (namespace !== undefined)
    return (
      used.has(namespace) &&
      isModelSourceText(namespace) &&
      /^\.\.?\/./.test(from)
    );

  if (
    file === INDEX ||
    !(from.startsWith("document-models/") || /^\.\.?\/./.test(from))
  )
    return false;
  const names = statement.getNamedImports();
  const [item] = names;
  if (
    names.length !== 1 ||
    item.isTypeOnly() ||
    !Node.isIdentifier(item.getNameNode()) ||
    item.getName() === "default" ||
    !schemaFirst.owns(from, item.getName())
  )
    return false;
  const alias = item.getAliasNode();
  if (file === UPGRADE_MANIFESTS)
    return (
      /\/upgrades(?:\/(?:index|upgrade-manifest)\.js)?$/.test(from) &&
      !alias &&
      used.has(item.getName())
    );
  // A removed 5.x model can still appear in both aggregates.
  if (schemaFirst.unversioned(from)) return !alias && used.has(item.getName());
  const version = /\/v(\d+)(?:\/(?:index|module)\.js)?$/.exec(from)?.[1];
  return (
    version !== undefined &&
    alias?.getText() === item.getName() + "V" + version &&
    used.has(alias.getText())
  );
}

function isGeneratedExport(
  statement: ExportDeclaration,
  file: Aggregate,
  schemaFirst: SchemaFirstLinks,
): boolean {
  if (statement.isTypeOnly() || statement.getAttributes()) return false;
  const from = statement.getModuleSpecifierValue();
  const names = statement.getNamedExports();
  // `export {};` only marks a file as a module. Older boilerplate seeded it.
  if (from === undefined) return names.length === 0;
  const [item] = names;
  if (
    file !== INDEX ||
    names.length !== 1 ||
    item.isTypeOnly() ||
    !Node.isIdentifier(item.getNameNode()) ||
    item.getName() === "default"
  )
    return false;

  const name = item.getName();
  const alias = item.getAliasNode();
  if (from === "./upgrade-manifests.js")
    return name === "upgradeManifests" && !alias;
  if (from === LEGACY_DOCUMENT_MODELS_EXPORT)
    return name === "documentModels" && !alias;
  if (schemaFirst.entries.has(from))
    return name === "module" && alias !== undefined;
  if (!schemaFirst.owns(from, name)) return false;
  if (schemaFirst.unversioned(from)) return !alias;
  const version = /^\.\.?\/(?:.+\/)?[^/]+\/v(\d+)\/module\.js$/.exec(from)?.[1];
  return version !== undefined && alias?.getText() === name + "V" + version;
}

function isGeneratedStatement(
  statement: Statement,
  file: Aggregate,
  schemaFirst: SchemaFirstLinks,
  bindings: ReturnType<typeof aggregateBindings>,
): boolean {
  if (Node.isImportDeclaration(statement))
    return isGeneratedImport(statement, file, bindings.used, schemaFirst);
  if (Node.isExportDeclaration(statement))
    return isGeneratedExport(statement, file, schemaFirst);
  if (Node.isVariableStatement(statement)) {
    if (
      !statement.hasExportKeyword() ||
      statement.getModifiers().length !== 1 ||
      statement.getDeclarationKind() !== VariableDeclarationKind.Const
    )
      return false;
    return statement.getDeclarations().every((declaration) => {
      const name = declaration.getName();
      const initializer = declaration.getInitializer()?.getText() ?? "";
      if (file === INDEX && name === "indexSelectorPrograms") {
        return (
          initializer === "[]" &&
          /^readonly import\(["']document-model["']\)\.IndexSelectorProgram\[\]$/.test(
            declaration.getTypeNode()?.getText() ?? "",
          )
        );
      }
      if (
        file === INDEX &&
        name === "indexRestrictions" &&
        initializer === `${INDEX_SOURCE}.indexRestrictions`
      )
        return true;
      if (file === INDEX && name === "indexes") {
        if (
          !statement
            .getSourceFile()
            .getImportDeclarations()
            .some(isIndexSourceImport)
        )
          return false;
        const freeze = declaration.getInitializerIfKind(
          SyntaxKind.CallExpression,
        );
        const record = freeze?.getArguments()[0];
        return (
          freeze?.getExpression().getText() === "Object.freeze" &&
          freeze.getArguments().length === 1 &&
          Node.isObjectLiteralExpression(record) &&
          record.getProperties().every((property) => {
            if (!Node.isPropertyAssignment(property)) return false;
            const call = property.getInitializerIfKind(
              SyntaxKind.CallExpression,
            );
            return (
              call?.getExpression().getText() === BIND_INDEX &&
              call.getArguments().length === 2 &&
              Node.isStringLiteral(call.getArguments()[0]) &&
              call.getArguments()[1].getText() ===
                `${INDEX_SOURCE}.${property.getName()}`
            );
          })
        );
      }
      const value = declaration.getInitializer();
      if (file === INDEX) {
        const source = modelSourceName(value);
        return (
          /V\d+$/.test(name) &&
          source !== undefined &&
          bindings.imported.has(source)
        );
      }
      const expected =
        file === DOCUMENT_MODELS ? "documentModels" : "upgradeManifests";
      return (
        name === expected &&
        (listElements(value)?.every((entry) => {
          const source = referencedName(entry);
          return source !== undefined && bindings.imported.has(source);
        }) ??
          false)
      );
    });
  }
  return false;
}

function authoredStatements(
  file: Aggregate,
  text: string,
  schemaFirst: SchemaFirstLinks,
): string[] {
  const project = new Project({
    useInMemoryFileSystem: true,
    compilerOptions: { noLib: true, noResolve: true },
  });
  const parsed = project.createSourceFile(file, text);
  if (project.getProgram().getSyntacticDiagnostics(parsed).length)
    return ["Incomplete or invalid TypeScript"];
  if (
    file === INDEX &&
    findSelectorProgramExport(parsed.compilerNode) === "invalid"
  ) {
    return ["Conflicting indexSelectorPrograms declaration"];
  }
  const bindings = aggregateBindings(parsed, file);
  // Each generated list or barrel names a schema-first module once, even
  // when one statement uses its package alias and another a relative path.
  const modules = new Set<string>();
  return parsed
    .getStatements()
    .filter((statement) => {
      if (!isGeneratedStatement(statement, file, schemaFirst, bindings))
        return true;
      const from = Node.isExportDeclaration(statement)
        ? statement.getModuleSpecifierValue()
        : Node.isImportDeclaration(statement) &&
            statement.getNamedImports().length
          ? listSpecifier(statement)
          : undefined;
      if (!from) return false;
      const key = schemaFirst.directory(from);
      if (modules.has(key)) return true;
      modules.add(key);
      return false;
    })
    .map((statement) => statement.getText().split("\n")[0]);
}

function hadLegacyDocumentModelsExport(text: string | undefined): boolean {
  if (text === undefined) return false;
  return new Project({ useInMemoryFileSystem: true })
    .createSourceFile(INDEX, text)
    .getExportDeclarations()
    .some(
      (declaration) =>
        declaration.getModuleSpecifierValue() ===
          LEGACY_DOCUMENT_MODELS_EXPORT &&
        declaration
          .getNamedExports()
          .some((named) => named.getName() === "documentModels"),
    );
}

type SchemaFirstVersion = {
  readonly name: string;
  readonly directory: string;
  readonly version: string;
};

function publishedBinding(
  file: SourceFile,
  typeName: "DocumentModel" | "UpgradeManifest",
) {
  const declaration = getModelBinding(file, typeName);
  if (!declaration) return undefined;
  const name = declaration.getName();
  if (
    declaration.getVariableStatement()?.hasExportKeyword() ||
    file
      .getExportDeclarations()
      .some(
        (entry) =>
          !entry.getModuleSpecifier() &&
          !entry.isTypeOnly() &&
          entry
            .getNamedExports()
            .some(
              (item) =>
                !item.isTypeOnly() &&
                item.getName() === name &&
                (item.getAliasNode()?.getText() ?? name) === name,
            ),
      )
  )
    return declaration;
  throw new Error(
    `Cannot publish ${name} from ${file.getFilePath()}. Export it as a value before generating the document-models barrels.`,
  );
}

function schemaFirstModules(
  project: Project,
  directories: readonly string[],
): {
  readonly versions: readonly SchemaFirstVersion[];
  readonly manifests: readonly { name: string; directory: string }[];
} {
  // Use the files returned for each discovered slot. ts-morph may spell
  // the path differently on a case-insensitive volume or through a junction.
  const versions: SchemaFirstVersion[] = [];
  const manifests: { name: string; directory: string }[] = [];
  for (const path of directories) {
    const directory = basename(path);
    for (const version of readdirSync(path)) {
      if (!/^v\d+$/.test(version)) continue;
      const file = project.addSourceFileAtPathIfExists(
        join(path, version, "module.ts"),
      );
      if (!file) continue;
      const binding = publishedBinding(file, "DocumentModel");
      if (binding)
        versions.push({ name: binding.getName(), directory, version });
    }
    const file = project.addSourceFileAtPathIfExists(
      join(path, "upgrades", "upgrade-manifest.ts"),
    );
    if (!file) continue;
    const manifest = publishedBinding(file, "UpgradeManifest");
    if (manifest) manifests.push({ name: manifest.getName(), directory });
  }
  return {
    versions: sortBy(
      versions,
      ({ directory }) => directory,
      ({ version }) => version,
    ),
    manifests: uniqueBy(
      sortBy(manifests, ({ directory }) => directory),
      ({ name }) => name,
    ),
  };
}

/**
 * Removes the file's leading comment and returns it. A statement inserted at
 * the top would otherwise take the "do not edit" header along, so the header
 * goes back on top once the edits are done.
 */
function detachHeader(sourceFile: SourceFile) {
  const header = /^\/\*[\s\S]*?\*\/\n*/.exec(sourceFile.getFullText())?.[0];
  if (header !== undefined) sourceFile.removeText(0, header.length);
  return header;
}

function exportedNames(sourceFile: SourceFile) {
  return new Set(
    sourceFile
      .getExportDeclarations()
      .flatMap((declaration) =>
        declaration
          .getNamedExports()
          .map((named) =>
            (named.getAliasNode() ?? named.getNameNode()).getText(),
          ),
      ),
  );
}

// An empty export map is inconclusive for JavaScript, unresolved imports
// and declarations without their implementation. Follow star exports even
// when a TypeScript file between the barrel and the helper looks complete.
function canRetireExport(source: SourceFile, name: string) {
  const pending = new Set([source]);
  for (const file of pending) {
    if (
      file.isDeclarationFile() ||
      !/\.(?:ts|tsx|mts)$/.test(file.getFilePath()) ||
      file.getProject().getProgram().getSyntacticDiagnostics(file).length ||
      exportedNames(file).has(name) ||
      file.getExportedDeclarations().has(name)
    )
      return false;
    for (const entry of file.getExportDeclarations()) {
      if (entry.compilerNode.exportClause) continue;
      const target = entry.getModuleSpecifierSourceFile();
      if (!target) return false;
      pending.add(target);
    }
  }
  return true;
}

// A caller can apply migrateDocumentModel and regenerate in another process.
// The old module files are gone. Match their names against the declarations
// that the migration wrote into family.ts, without running the model.
function convertedBinding(
  project: Project,
  target: string,
  name: string,
): boolean {
  const leaf = basename(target);
  const version = /^v(\d+)$/.exec(leaf)?.[1];
  if (version === undefined && leaf !== "upgrades") return false;
  const path = join(dirname(target), "family.ts");
  const index = join(target, "index.ts");
  if (
    ![path, index].every((file) =>
      lstatSync(file, { throwIfNoEntry: false })?.isFile(),
    )
  )
    return false;
  const family = project.addSourceFileAtPath(path);
  const entry = project.addSourceFileAtPath(index);
  const declarations = entry.getExportedDeclarations().get(name);
  if (
    declarations?.length !== 1 ||
    !Node.isVariableDeclaration(declarations[0])
  )
    return false;
  const [declaration] = declarations;
  if (version === undefined) {
    const manifest = declaration.getName();
    return (
      declaration.getSourceFile() === entry &&
      family
        .getImportDeclaration("./upgrades/index.js")
        ?.getNamedImports()
        .some(
          (item) =>
            item.getName() === manifest &&
            item.getAliasNode()?.getText() === "declaredUpgradeManifest",
        ) === true &&
      family.getVariableDeclaration(manifest)?.getInitializer()?.getText() ===
        "family.upgradeManifest"
    );
  }
  const names = project.addSourceFileAtPathIfExists(join(target, "names.ts"));
  if (!names || declaration.getSourceFile() !== names) return false;
  const module = declaration.getInitializer();
  if (
    !Node.isIdentifier(module) ||
    !names
      .getImportDeclaration("../family.js")
      ?.getNamedImports()
      .some(
        (item) => item.getName() === module.getText() && !item.getAliasNode(),
      )
  )
    return false;
  const binding = family.getVariableDeclaration(module.getText());
  if (!binding?.isExported()) return false;
  const initializer = binding.getInitializer();
  return (
    Node.isCallExpression(initializer) &&
    initializer.getExpression().getText() === "family.at" &&
    initializer.getArguments().length === 1 &&
    initializer.getArguments()[0].getText() === version
  );
}

type SchemaFirstLinks = ReturnType<typeof schemaFirstLinks>;

function schemaFirstLinks(
  project: Project,
  projectDir: string,
  converted: ReadonlySet<string>,
  modelsDir: string,
) {
  const output = canonicalDocumentModelsDir(projectDir);
  const { directories, documentModelsDir } = discoverDocumentModelDirectories(
    projectDir,
    modelsDir,
  );
  const models: string[] = [];
  const entries = new Set<string>();
  const modules = new Set<string>();
  for (const { name, path, kind } of directories) {
    if (kind === "module") modules.add(realPathThroughExistingParent(path));
    if (kind === "stored" || kind === "generated") models.push(path);
    else if (!converted.has(name)) continue;
    entries.add(
      emittedImportPath(
        output,
        projectDir,
        `./${relative(projectDir, join(path, "index.ts")).replaceAll("\\", "/")}`,
      ),
    );
  }
  const directory = (from: string) =>
    resolve(
      output,
      from
        .replace(/^document-models\//, "./")
        .replace(/\/(?:index|module|upgrade-manifest)\.js$/, ""),
    );
  const modelRoots = new Set(
    [output, documentModelsDir].map(realPathThroughExistingParent),
  );
  // A 5.x list import and the corresponding export both point directly
  // into a model folder, including when the sources use a custom root.
  const unversioned = (from: string) =>
    /^\.\.?\/(?:.+\/)?[^/]+\/module\.js$/.test(from) &&
    modelRoots.has(realPathThroughExistingParent(dirname(directory(from))));
  // A path and a version-shaped alias also fit a handwritten helper. For
  // live modules, use the very same declaration the writer will emit.
  const bindings = new Map<string, string>();
  const schema = schemaFirstModules(project, models);
  const roots = new Set([
    ...modules,
    ...models.map(realPathThroughExistingParent),
  ]);
  for (const { directory, version, name } of schema.versions)
    bindings.set(
      realPathThroughExistingParent(
        resolve(documentModelsDir, directory, version),
      ),
      name,
    );
  for (const { directory, name } of schema.manifests)
    bindings.set(
      realPathThroughExistingParent(
        resolve(documentModelsDir, directory, "upgrades"),
      ),
      name,
    );
  function owns(from: string, name: string) {
    const path = directory(from);
    if (!pathWithin(projectDir, path)) return false;
    const target = realPathThroughExistingParent(path);
    if (!pathWithin(realPathThroughExistingParent(projectDir), target))
      return false;
    // An extensionless list import can resolve to v1.ts or upgrades.js
    // before it reaches a directory of the same name.
    if (
      !from.endsWith(".js") &&
      DOCUMENT_MODEL_ENTRY_FILES.some((entry) =>
        lstatSync(target + extname(entry), {
          throwIfNoEntry: false,
        }),
      )
    )
      return false;
    const binding = bindings.get(target);
    if (binding === name) return true;
    if (!lstatSync(path, { throwIfNoEntry: false })) return true;

    const leaf = basename(target);
    const versioned =
      !roots.has(target) && (/^v\d+$/.test(leaf) || leaf === "upgrades");
    const model = versioned ? dirname(target) : target;
    if (!roots.has(model)) return false;
    const manifest = versioned && leaf === "upgrades";
    const module = manifest ? "upgrade-manifest" : "module";
    const expected = manifest
      ? camelCase(basename(model)) + "UpgradeManifest"
      : pascalCase(basename(model));
    const migrated =
      versioned && modules.has(model) && convertedBinding(project, path, name);
    // Only retire a stale link if its declaration has disappeared. A
    // handwritten helper can still export the former model's exact name.
    const candidates = [module];
    if (!from.endsWith("/module.js") && !from.endsWith("/upgrade-manifest.js"))
      candidates.push("index");
    for (const base of candidates) {
      for (const entry of DOCUMENT_MODEL_ENTRY_FILES) {
        const file = join(path, base + extname(entry));
        const info = lstatSync(file, { throwIfNoEntry: false });
        if (!info) continue;
        if (!info.isFile() || !file.endsWith(".ts")) return false;
        // Migration keeps vN/index.ts and upgrades/index.ts as public
        // aliases for the family. It always removes the old module file.
        if (migrated && base === "index") continue;
        if (!binding) return false;
        const source = project.addSourceFileAtPath(file);
        if (!canRetireExport(source, name)) return false;
      }
    }
    // A schema-first version or manifest takes its name from the source.
    // Its previous name can differ from the folder after a rename. A
    // converted model has no such source, so require a known legacy name.
    return (versioned && !modules.has(model)) || name === expected || migrated;
  }
  return { entries, directory, unversioned, owns, schema };
}

/** Refuses a barrel rewrite before generation changes any model or metadata. */
export function assertDocumentModelAggregatesWritable(
  project: Project,
  projectDir: string,
  /**
   * Model directories `ph migrate` just converted, whose barrel
   * statements codegen wrote while they were legacy.
   */
  formerlySchemaFirst: ReadonlySet<string> = new Set(),
): void {
  checkedSchemaFirstModules(
    project,
    projectDir,
    formerlySchemaFirst,
    documentModelsDirOf(projectDir).path,
  );
}

function checkedSchemaFirstModules(
  project: Project,
  projectDir: string,
  formerlySchemaFirst: ReadonlySet<string>,
  modelsDir: string,
) {
  for (const file of AGGREGATES) {
    assertUnlinkedProjectFile(projectDir, join("document-models", file));
  }
  generatedPackageEntries(project, projectDir);
  const schemaFirst = schemaFirstLinks(
    project,
    projectDir,
    formerlySchemaFirst,
    modelsDir,
  );
  const authored = AGGREGATES.flatMap((file) => {
    const text = currentText(
      project,
      join(canonicalDocumentModelsDir(projectDir), file),
    );
    return text === undefined
      ? []
      : authoredStatements(file, text, schemaFirst).map(
          (statement) => `- document-models/${file}: ${statement}`,
        );
  });
  if (authored.length > 0) {
    throw new Error(
      [
        "Codegen rebuilds the document-models barrels, which hold statements it did not write, so nothing was generated:",
        ...authored,
        "Move these statements into another module, then generate again.",
      ].join("\n"),
    );
  }
  return schemaFirst.schema;
}

/**
 * Writes `document-models/index.ts`, `document-models.ts` and
 * `upgrade-manifests.ts` from the package's whole inventory: every
 * schema-first module the stored and generated directories hold, then every
 * `defineDocumentModel` model and upgrade manifest, each once. Each file is rebuilt, so
 * a removed or renamed model leaves no export behind. Nothing is created
 * for a package without models. Returns the files whose text changed.
 */
export async function writeDocumentModelAggregates(
  project: Project,
  inventory: DocumentModelInventory,
  formerlySchemaFirst: ReadonlySet<string> = new Set(),
): Promise<SourceFile[]> {
  const outputDir = canonicalDocumentModelsDir(inventory.projectDir);
  const paths = Object.fromEntries(
    AGGREGATES.map((file) => [file, join(outputDir, file)]),
  ) as Record<Aggregate, string>;
  const before = Object.fromEntries(
    AGGREGATES.map((file) => [file, currentText(project, paths[file])]),
  ) as Record<Aggregate, string | undefined>;

  const schemaFirst = checkedSchemaFirstModules(
    project,
    inventory.projectDir,
    formerlySchemaFirst,
    inventory.documentModelsDir,
  );

  const empty =
    schemaFirst.versions.length === 0 &&
    schemaFirst.manifests.length === 0 &&
    inventory.documentModels.length === 0 &&
    inventory.upgradeManifests.length === 0 &&
    !inventory.indexDeclarations?.entry;
  if (empty && AGGREGATES.every((file) => before[file] === undefined)) {
    return [];
  }
  const legacyExport = hadLegacyDocumentModelsExport(before[INDEX]);
  const modelsDir: DocumentModelsDir = {
    path: inventory.documentModelsDir,
    canonical: resolve(inventory.documentModelsDir) === resolve(outputDir),
  };
  /** The barrels link stored models by alias in ./document-models, by relative path elsewhere. */
  const moduleExport = (directory: string, version: string) =>
    modelsDir.canonical
      ? `./${directory}/${version}/module.js`
      : emittedImportPath(
          outputDir,
          inventory.projectDir,
          `./${relative(inventory.projectDir, join(modelsDir.path, directory, version, "module.ts")).replaceAll("\\", "/")}`,
        );

  const models = project.createSourceFile(
    paths[DOCUMENT_MODELS],
    documentModelsTemplate,
    { overwrite: true },
  );
  const modelList = models
    .getVariableDeclarationOrThrow("documentModels")
    .getFirstDescendantByKindOrThrow(SyntaxKind.ArrayLiteralExpression);
  for (const { name, directory, version } of schemaFirst.versions) {
    const exportName = `${name}${capitalize(version)}`;
    models.addImportDeclaration({
      namedImports: [`${name} as ${exportName}`],
      moduleSpecifier: documentModelImport(
        modelsDir,
        outputDir,
        directory,
        version,
      ),
    });
    modelList.addElement(exportName);
  }

  const index = project.createSourceFile(
    paths[INDEX],
    documentModelsIndexTemplate,
    { overwrite: true },
  );
  for (const { name, directory, version } of schemaFirst.versions) {
    index.addExportDeclaration({
      namedExports: [`${name} as ${name}${capitalize(version)}`],
      moduleSpecifier: moduleExport(directory, version),
    });
  }
  // Upgrade manifests ride the same subpath so node-side package loaders
  // (reactor-api) can pick them up without importing the package root, which
  // would pull editors into a node process.
  index.addExportDeclaration({
    namedExports: ["upgradeManifests"],
    moduleSpecifier: "./upgrade-manifests.js",
  });
  if (legacyExport) {
    index.addExportDeclaration({
      namedExports: ["documentModels"],
      moduleSpecifier: LEGACY_DOCUMENT_MODELS_EXPORT,
    });
  }

  const manifests = project.createSourceFile(
    paths[UPGRADE_MANIFESTS],
    upgradeManifestsTemplate,
    { overwrite: true },
  );
  const manifestList = manifests
    .getVariableDeclarationOrThrow("upgradeManifests")
    .getFirstDescendantByKindOrThrow(SyntaxKind.ArrayLiteralExpression);
  for (const { name, directory } of schemaFirst.manifests) {
    manifests.addImportDeclaration({
      namedImports: [name],
      moduleSpecifier: documentModelImport(
        modelsDir,
        outputDir,
        directory,
        "upgrades",
      ),
    });
    manifestList.addElement(name);
  }

  const files = [index, models, manifests];
  for (const file of files) await formatSourceFileWithPrettier(file);
  if (addModelEntries({ index, models, manifests }, inventory, outputDir)) {
    for (const file of files) await formatSourceFileWithPrettier(file);
  }
  const entries = await updatePackageIndexExports(index, inventory.projectDir);
  return [
    ...files.filter(
      (file) => file.getFullText() !== before[file.getBaseName() as Aggregate],
    ),
    ...entries,
  ];
}

function addModelEntries(
  files: {
    readonly index: SourceFile;
    readonly models: SourceFile;
    readonly manifests: SourceFile;
  },
  inventory: DocumentModelInventory,
  outputDir: string,
): boolean {
  if (
    inventory.documentModels.length === 0 &&
    inventory.upgradeManifests.length === 0 &&
    !inventory.indexDeclarations?.entry
  ) {
    return false;
  }
  const { index, models, manifests } = files;
  const all = [index, models, manifests];
  const headers = all.map(detachHeader);
  const aliases = new Map(
    unique(
      [...inventory.documentModels, ...inventory.upgradeManifests]
        .map(({ source }) => source.specifier)
        .sort(),
    ).map((specifier, position) => [specifier, `${ALIAS_PREFIX}${position}`]),
  );
  const reference = ({ source }: { source: DefinitionSource }) =>
    accessPath(aliases.get(source.specifier) ?? "", source.exportPath);
  const importAliases = (
    sourceFile: SourceFile,
    entries: readonly { source: DefinitionSource }[],
  ) => {
    for (const specifier of unique(
      entries.map(({ source }) => source.specifier),
    )) {
      sourceFile.addImportDeclaration({
        namespaceImport: aliases.get(specifier) ?? "",
        moduleSpecifier: emittedImportPath(
          outputDir,
          inventory.projectDir,
          specifier,
        ),
      });
    }
  };

  const taken = exportedNames(index);
  const declarations = inventory.indexDeclarations;
  if (
    declarations?.plans.some(
      ({ plan }) => plan.source === "model" && "selector" in plan,
    )
  ) {
    if (taken.has("indexSelectorPrograms"))
      throw new Error(
        "PH-DM-INDEX-EXPORT: the selector program export name is reserved.",
      );
    taken.add("indexSelectorPrograms");
    index.addVariableStatement({
      isExported: true,
      declarationKind: VariableDeclarationKind.Const,
      declarations: [
        {
          name: "indexSelectorPrograms",
          type: 'readonly import("document-model").IndexSelectorProgram[]',
          initializer: "[]",
        },
      ],
    });
  }
  if (declarations?.entry) {
    const packagePlans = declarations.plans.filter(
      ({ plan }) => plan.source === "package",
    );
    for (const name of [
      "indexes",
      ...(declarations.exportsRestrictions ? ["indexRestrictions"] : []),
      ...packagePlans.map(({ plan }) => plan.name),
    ]) {
      if (taken.has(name))
        throw new Error(
          `PH-DM-INDEX-EXPORT: document-models/index.ts already exports ${name}. Choose a distinct index name.`,
        );
      taken.add(name);
    }
    if (packagePlans.length) {
      index.addImportDeclaration({
        namedImports: [{ name: "bindPackageIndex", alias: BIND_INDEX }],
        moduleSpecifier: "document-model",
      });
    }
    index.addImportDeclaration({
      namespaceImport: INDEX_SOURCE,
      moduleSpecifier: emittedImportPath(
        outputDir,
        inventory.projectDir,
        declarations.entry.specifier,
      ),
    });
    const bindings = packagePlans.map(
      ({ plan }) =>
        `${plan.name}: ${BIND_INDEX}(${JSON.stringify(declarations.packageName)}, ${INDEX_SOURCE}.${plan.name})`,
    );
    index.addVariableStatement({
      isExported: true,
      declarationKind: VariableDeclarationKind.Const,
      declarations: [
        {
          name: "indexes",
          initializer: `Object.freeze({${bindings.join(", ")}})`,
        },
      ],
    });
    if (declarations.exportsRestrictions) {
      index.addVariableStatement({
        isExported: true,
        declarationKind: VariableDeclarationKind.Const,
        declarations: [
          {
            name: "indexRestrictions",
            initializer: `${INDEX_SOURCE}.indexRestrictions`,
          },
        ],
      });
    }
  }
  importAliases(index, inventory.documentModels);
  for (const model of inventory.documentModels) {
    const names = [model.aggregateExportName];
    for (const alias of model.versionAliases ?? []) {
      const suffix = `V${model.version}`;
      const folder = dirname(
        resolve(inventory.projectDir, model.source.specifier),
      );
      if (
        convertedBinding(
          index.getProject(),
          join(folder, `v${model.version}`),
          alias.slice(0, -suffix.length),
        )
      ) {
        names.push(alias);
      }
    }
    for (const name of names) {
      if (taken.has(name)) {
        throw new Error(
          `document-models/index.ts already exports ${name}, so the model ${model.documentType} needs another name.`,
        );
      }
      taken.add(name);
      index.addVariableStatement({
        isExported: true,
        declarationKind: VariableDeclarationKind.Const,
        declarations: [{ name, initializer: reference(model) }],
      });
    }
  }
  importAliases(models, inventory.documentModels);
  const modelList = models
    .getVariableDeclarationOrThrow("documentModels")
    .getFirstDescendantByKindOrThrow(SyntaxKind.ArrayLiteralExpression);
  for (const model of inventory.documentModels) {
    modelList.addElement(reference(model));
  }

  importAliases(manifests, inventory.upgradeManifests);
  const manifestList = manifests
    .getVariableDeclarationOrThrow("upgradeManifests")
    .getFirstDescendantByKindOrThrow(SyntaxKind.ArrayLiteralExpression);
  for (const manifest of inventory.upgradeManifests) {
    manifestList.addElement(reference(manifest));
  }
  all.forEach((file, position) => {
    const header = headers[position];
    if (header !== undefined) file.insertText(0, `${header.trimEnd()}\n`);
  });
  return true;
}
