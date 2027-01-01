import { camelCase, constantCase, pascalCase } from "change-case";
import { Kind } from "graphql";
import { posix } from "node:path";
import { Node, type Project, type SourceFile, SyntaxKind } from "ts-morph";
import {
  modelIndexTemplate,
  type DocumentModelTemplateArgs,
  upgradesIndexTemplate,
  versionIndexTemplate,
} from "../templates/scaffold/document-model.js";
import { formatFileText } from "../utils/format-with-prettier.js";
import { getModelBinding } from "../utils/syntax-getters.js";
import {
  MODEL_UTILS,
  namesFilesText,
} from "./document-model-migration/names-files.js";
import {
  type ConvertedErrors,
  convertedErrors,
  errorsFileText,
} from "./document-model-migration/errors-file.js";
import { refuseAll } from "./document-model-migration/operation-errors.js";
import {
  CODE_FILE,
  checkMovedSource,
  type DocumentModelMigration,
  type DocumentModelMigrationFile,
  type DocumentModelMigrationReference,
  type DocumentModelMigrationReferenceKind,
  type DocumentModelMigrationRefusal,
  exportedNames,
  formatOptionsOf,
  GENERATED_HEADER,
  type Input,
  isTestFile,
  literal,
  migrationInput,
  migrationProject,
  moduleKey,
  type ModulePlan,
  refuse,
  Refused,
  sourceFile,
  unwrapExpression,
  type VersionContext,
  verbatimModuleSyntaxOf,
} from "./document-model-migration/context.js";
import { definitionFileText } from "./document-model-migration/definition.js";
import { valueImportNames } from "./subgraph-migration/source-imports.js";
import { importBindings } from "./migration-ast.js";
import {
  importCycle,
  rebaseText,
  type Removal,
  replaced,
  resolveSpecifier,
  rewrites,
  rewriteImports,
  runsNothing,
  specifierFor,
  type NamedString,
  type Unresolved,
  WHOLE,
  withoutUnusedImports,
  withTypeOnlyModelImports,
} from "./document-model-migration/imports.js";
import {
  moduleFileText,
  reducerFiles,
} from "./document-model-migration/modules.js";
import {
  checkOperationNames,
  checkOperationScopes,
  declaredTypes,
  readModel,
} from "./document-model-migration/stored-model.js";

export type {
  DocumentModelMigration,
  DocumentModelMigrationFile,
  DocumentModelMigrationRefusal,
  DocumentModelMigrationReference,
  DocumentModelMigrationReferenceKind,
} from "./document-model-migration/context.js";

/**
 * @experimental Converts the schema-first document model in
 * `<documentModelsDir>/<dirName>/` into a `defineDocumentModel` one: a `definition.ts`,
 * one module file per module that keeps each reducer's body, and a family
 * that materializes every version. Each version's `index.ts` keeps exporting
 * the names the generated code exported, derived from the declarations, and
 * imports of deleted generated files anywhere in `files` are rewritten.
 * `files` holds the project's source files by project-relative path.
 * Nothing is read from or written to disk.
 */
export async function migrateDocumentModel(options: {
  /** Project-relative, without `./`, such as `document-models`. */
  readonly documentModelsDir: string;
  readonly dirName: string;
  readonly files: ReadonlyMap<string, string>;
  /** Hosts with project aliases or package mappings supply their resolutions, checked before replacing targets. */
  readonly moduleReferences?: readonly DocumentModelMigrationReference[];
  /** Renames a type named like a scalar instead of refusing the model. */
  readonly renameConflictingTypes?: boolean;
}): Promise<DocumentModelMigration> {
  const input = migrationInput(options);
  try {
    return await convert(input, options.files);
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    return {
      kind: "refused",
      dirName: options.dirName,
      refusals: error.refusals,
    };
  }
}

async function convert(
  input: Input,
  original: ReadonlyMap<string, string>,
): Promise<DocumentModelMigration> {
  const root = `${input.modelsDir}/${input.dirName}`;
  const project = migrationProject(input);
  const { model, specFile } = readModel(input);
  for (const specification of model.specifications) {
    checkOperationScopes(specFile, specification);
  }
  const versions = model.specifications.map(({ version }) => version);
  // The three package barrels refer to the names in the individual
  // generated files. A version or manifest may have been renamed separately.
  function legacyBinding(
    path: string,
    type: "DocumentModel" | "UpgradeManifest",
  ) {
    if (!input.files.has(path)) return undefined;
    const file = sourceFile(project, input, path);
    const declaration =
      getModelBinding(file, type) ??
      file
        .getVariableStatements()
        .find((statement) => statement.isExported())
        ?.getDeclarations()[0];
    return declaration && Node.isIdentifier(declaration.getNameNode())
      ? declaration.getName()
      : undefined;
  }
  const moduleName = (version: number) =>
    legacyBinding(`${root}/v${version}/module.ts`, "DocumentModel");
  // Renaming the value in v1/module.ts doesn't rename the generated
  // types used by reducers. Keep the type prefix and alias the value.
  const typesPath = `${root}/v${versions[0]}/gen/types.ts`;
  const aliases = input.files.has(typesPath)
    ? sourceFile(project, input, typesPath)
        .getTypeAliases()
        .map((type) => type.getName())
    : [];
  const prefixes = aliases
    .filter((name) => name.endsWith("PHState"))
    .map((name) => name.slice(0, -"PHState".length))
    .filter((prefix) => prefix && aliases.includes(prefix + "Document"));
  const modelPascal =
    prefixes.length === 1
      ? prefixes[0]
      : (moduleName(versions[0]) ?? pascalCase(model.name));
  const manifestPath = `${root}/upgrades/upgrade-manifest.ts`;
  const legacyManifest = legacyBinding(manifestPath, "UpgradeManifest");
  // camelCase("P&L Notes") and camelCase("PLNotes") differ. Use the
  // spelling actually emitted by the previous generator when available.
  const displayCamel = camelCase(model.name);
  const modelCamel =
    legacyManifest === `${displayCamel}UpgradeManifest`
      ? displayCamel
      : camelCase(modelPascal);
  const graphQLName = pascalCase(model.name);
  const templateArgs: DocumentModelTemplateArgs = {
    displayName: model.name,
    pascalName: modelPascal,
    camelName: modelCamel,
    kebabName: input.dirName,
    documentType: model.id,
    extension: model.extension,
    author: {
      name: model.author?.name ?? "",
      website: model.author?.website ?? null,
    },
  };
  const notes: string[] = [];
  const storedFile = `${root}/${input.dirName}.json`;
  if (specFile !== storedFile) {
    notes.push(
      `${root} has no ${input.dirName}.json, so its specification was read from ${specFile}, which an earlier ph generate wrote from it.`,
    );
  }
  const renamedTypes: { version: number; from: string; to: string }[] = [];
  const latest = versions.at(-1)!;
  const manifestName = `${modelCamel}UpgradeManifest`;
  const familyFile = `${root}/family.ts`;
  /** The files the model loads, whose imports of a kept entry move to the names' own files. */
  const loadedByModel = (path: string) =>
    path.startsWith(`${root}/`) && CODE_FILE.test(path) && !isTestFile(path);
  /** Old paths whose content goes away or moves, and where it went. */
  const removals = new Map<string, Removal>([[storedFile, replaced()]]);
  /** New files the migration writes; it formats them. */
  const written = new Map<string, string>();
  /** Kept, moved and module files, at their new paths: their imports are rewritten. */
  const rewritten = new Map<string, string>();
  /** Each name a version's index.ts exports, and the file that defines it. */
  const versionNames = new Map<number, ReadonlyMap<string, string>>();
  const legacyVersions = new Map<string, string>();

  // Every error refusal of every version is reported at once.
  const errorPlans = new Map<number, ConvertedErrors>();
  const errorRefusals: DocumentModelMigrationRefusal[] = [];
  for (const specification of model.specifications) {
    const planned = convertedErrors({
      input,
      project,
      root,
      dir: `${root}/v${specification.version}`,
      documentType: model.id,
      specification,
      specFile,
    });
    errorPlans.set(specification.version, planned.errors);
    errorRefusals.push(...planned.refusals);
    notes.push(...planned.notes);
  }
  refuseAll(errorRefusals);

  for (const version of versions) {
    const path = `${root}/v${version}/gen/index.ts`;
    if (!input.files.has(path)) {
      refuse(
        path,
        1,
        `Version ${version} has no generated code in ${root}/v${version}/gen.`,
        "Restore the folder, for example from version control, then migrate again. For a version that was never generated, first run `ph generate document-model --all` with the Powerhouse version the project used before the upgrade.",
      );
    }
  }
  for (const version of versions.slice(1)) {
    const path = `${root}/upgrades/v${version}.ts`;
    if (!input.files.has(path)) {
      refuse(
        path,
        1,
        `Version ${version} has no upgrade transition in upgrades/v${version}.ts.`,
        `Write the transition in that file and export it as v${version}, then migrate again.`,
      );
    }
    if (!exportedNames(sourceFile(project, input, path)).has(`v${version}`)) {
      refuse(
        path,
        1,
        `upgrades/v${version}.ts exports no transition named v${version}.`,
        `Export the transition into version ${version} as v${version}.`,
      );
    }
  }

  for (const specification of model.specifications) {
    const version = specification.version;
    const dir = `${root}/v${version}`;
    for (const path of input.files.keys()) {
      if (path.startsWith(`${dir}/src/`) && CODE_FILE.test(path)) {
        checkMovedSource(sourceFile(project, input, path), path);
      }
    }
    const { types, renamed } = declaredTypes(specification, specFile, {
      enabled: input.renameConflictingTypes,
      prefix: graphQLName,
    });
    for (const [from, to] of renamed) {
      renamedTypes.push({ version, from, to });
      notes.push(
        `Version ${version}: the GraphQL type ${from} is now ${to}, because ${from} is a scalar's name. Queries that name it, such as fragments on it, need the new name; its TypeScript name in v${version}/schema.ts stays ${from}.`,
      );
    }
    const globalRoot = `${graphQLName}State`;
    const localRoot =
      specification.state.local.schema.trim() === ""
        ? undefined
        : `${graphQLName}LocalState`;
    for (const rootName of [globalRoot, localRoot]) {
      if (rootName === undefined) continue;
      const declared = types.get(rootName);
      if (declared?.node.kind !== Kind.OBJECT_TYPE_DEFINITION) {
        refuse(
          specFile,
          undefined,
          `Version ${version} declares no object type ${rootName}, the state root the model's name derives.`,
          `Name the state type ${rootName}.`,
        );
      }
    }
    checkOperationNames(specFile, specification, types);
    const context: VersionContext = {
      input,
      project,
      specification,
      version,
      dir,
      specFile,
      model,
      modelPascal,
      modelCamel,
      types,
      globalRoot,
      localRoot,
      renamed,
      errors: errorPlans.get(version)!,
      notes,
    };

    const byBinding = reducerFiles(project, input, dir);
    const takenFiles = new Set<string>();
    const plans: ModulePlan[] = specification.modules.map((module) => {
      const pascal = pascalCase(module.name);
      const binding =
        [modelCamel, displayCamel, camelCase(modelPascal)]
          .map((prefix) => prefix + pascal)
          .find((name) => byBinding.has(name + "Operations")) ??
        modelCamel + pascal;
      const reducerFile = byBinding.get(binding + "Operations");
      const base =
        reducerFile === undefined
          ? module.name.replace(/[^\w-]+/g, "-").toLowerCase()
          : posix.basename(reducerFile, ".ts");
      let fileName = base;
      for (let suffix = 2; takenFiles.has(fileName); suffix++) {
        fileName = `${base}-${suffix}`;
      }
      takenFiles.add(fileName);
      return {
        stored: module,
        key: moduleKey(module.name),
        pascal,
        constName: binding,
        path: `${dir}/modules/${fileName}.ts`,
        reducerFile,
      };
    });
    if (
      new Set(plans.map((plan) => camelCase(plan.key))).size !== plans.length
    ) {
      refuse(
        specFile,
        undefined,
        `Two modules of version ${version} derive the same key.`,
        "Rename one of the modules.",
      );
    }

    written.set(`${dir}/definition.ts`, definitionFileText(context));
    // The runtime does not fill a default; GraphQL does.
    for (const [name, { node }] of context.types) {
      if (node.kind !== Kind.INPUT_OBJECT_TYPE_DEFINITION) continue;
      for (const field of node.fields ?? []) {
        if (
          field.type.kind !== Kind.NON_NULL_TYPE ||
          field.defaultValue === undefined
        ) {
          continue;
        }
        context.notes.push(
          `Version ${version}: ${name}.${field.name.value} has a default, so a caller of the converted model may omit it, and the reducer then receives undefined rather than the default. A reducer that reads it as always set no longer type-checks; handle the missing value there.`,
        );
      }
    }

    for (const plan of plans) {
      if (input.files.has(plan.path)) {
        refuse(
          plan.path,
          1,
          `${plan.path} already exists.`,
          "Move the file away, then migrate again.",
        );
      }
      const { text, helpers } = moduleFileText(context, plan);
      written.set(plan.path, text);
      rewritten.set(plan.path, text);
      if (plan.reducerFile !== undefined) {
        removals.set(plan.reducerFile, replaced(helpers));
      }
    }

    written.set(
      `${dir}/version.ts`,
      versionIndexTemplate(
        templateArgs,
        version,
        plans.map((plan) => ({
          constName: plan.constName,
          file: posix.basename(plan.path, ".ts"),
        })),
        "family",
      ),
    );

    // The custom code of src/ moves beside the definition, src/index.ts to
    // custom.ts; the hooks stay. The version's index.ts exports them with the
    // names the generated code exported.
    const hooksPath = `${dir}/hooks.ts`;
    const reserved = (path: string) =>
      [
        `${dir}/definition.ts`,
        `${dir}/index.ts`,
        `${dir}/errors.ts`,
        `${dir}/version.ts`,
        `${dir}/schema.ts`,
        `${dir}/names.ts`,
      ].includes(path) ||
      (path === hooksPath && input.files.has(hooksPath)) ||
      path.startsWith(`${dir}/modules/`);
    /** Generated files of the version root, which the migration removes. */
    const deletedLater = (path: string) =>
      path.startsWith(`${dir}/gen/`) ||
      GENERATED_VERSION_FILES.some((name) => path === `${dir}/${name}`);
    const taken = (path: string) =>
      reserved(path) ||
      (input.files.has(path) &&
        !path.startsWith(`${dir}/src/`) &&
        !deletedLater(path)) ||
      [...removals.values()].some(
        (removal) => removal.kind === "moved" && removal.to === path,
      ) ||
      written.has(path);
    // A suffix goes before the whole extension, so x.test.ts stays a test.
    const free = (path: string) => {
      const base = posix.basename(path);
      const dot = base.indexOf(".");
      const stem = dot === -1 ? base : base.slice(0, dot);
      const extension = dot === -1 ? "" : base.slice(dot);
      let next = path;
      for (let suffix = 2; taken(next); suffix++) {
        next = `${posix.dirname(path)}/${stem}-${suffix}${extension}`;
      }
      return next;
    };
    const move = (from: string, to: string) => {
      if (CODE_FILE.test(from)) {
        checkMovedSource(sourceFile(project, input, from), from);
      }
      removals.set(from, { kind: "moved", to });
      const text = input.files.get(from)!;
      rewritten.set(
        to,
        CODE_FILE.test(from)
          ? rebaseText(text.replace(GENERATED_HEADER, ""), from, to)
          : text,
      );
    };
    const customUtilsPath = `${dir}/src/utils.ts`;
    if (input.files.has(customUtilsPath)) {
      const overrides = [
        ...exportedNames(sourceFile(project, input, customUtilsPath)).keys(),
      ].filter((name) => MODEL_UTILS.has(name));
      if (overrides.length > 0) {
        refuse(
          customUtilsPath,
          1,
          `${customUtilsPath} exports ${overrides.join(", ")}, which replace the generated utils of version ${version}. A document model written with defineDocumentModel cannot replace its utils, so hosts would stop using them.`,
          `Rename ${overrides.join(", ")} so they add to the utils instead of replacing one, and call them where you need them, then migrate again.`,
        );
      }
    }
    const customIndex = `${dir}/src/index.ts`;
    // The package's barrels loaded every version's generated barrel, and so
    // src/utils.ts and src/index.ts and what they import, with the model.
    // Afterwards they load with the model's index.ts only for the latest
    // version. An earlier version's code that runs at load would stop running
    // with the model, unless a reducer, which stays loaded, imports it too.
    const keptLoaded = customLoads(
      project,
      input,
      root,
      dir,
      [
        ...plans.flatMap(({ reducerFile }) => reducerFile ?? []),
        // The upgrade transitions stay loaded with the model too.
        ...[...input.files.keys()].filter(
          (path) =>
            /^v\d+\.ts$/.test(posix.basename(path)) &&
            posix.dirname(path) === `${root}/upgrades`,
        ),
      ],
      true,
    );
    const earlierLoads =
      version === latest
        ? []
        : customLoads(project, input, root, dir, [
            customUtilsPath,
            customIndex,
          ]);
    for (const path of earlierLoads) {
      if (keptLoaded.has(path)) continue;
      const statement = loadTimeStatement(sourceFile(project, input, path));
      if (statement !== undefined) {
        refuse(
          path,
          statement.getStartLineNumber(),
          `${path} runs code when it loads. The generated code of version ${version} loaded it with the model; after the migration only an import of v${version}/index.ts loads it, so that code would no longer run when the model loads.`,
          "Move the code into a reducer or a function the host calls, or import the file from a reducer, then migrate again.",
        );
      }
    }
    const customNames = input.files.has(customIndex)
      ? [...exportedNames(sourceFile(project, input, customIndex)).keys()]
      : [];
    let customPath: string | undefined;
    for (const path of [...input.files.keys()]) {
      // Reducer files became modules; anything else under src/ moves.
      if (!path.startsWith(`${dir}/src/`) || removals.has(path)) continue;
      if (path === customIndex) continue;
      move(path, free(`${dir}/${path.slice(`${dir}/src/`.length)}`));
    }
    if (input.files.has(customIndex)) {
      customPath = free(`${dir}/custom.ts`);
      move(customIndex, customPath);
    }
    const hooksNames = input.files.has(hooksPath)
      ? [...exportedNames(sourceFile(project, input, hooksPath)).keys()]
      : [];
    if (input.files.has(hooksPath)) {
      // The hooks stay where they are and are the project's own code now.
      rewritten.set(
        hooksPath,
        input.files.get(hooksPath)!.replace(GENERATED_HEADER, ""),
      );
    }

    // Generated files go; the names they exported move to schema.ts and
    // names.ts, and the error classes to errors.ts.
    const generated = [...input.files.keys()].filter(
      (path) =>
        path.startsWith(`${dir}/gen/`) ||
        [
          `${dir}/actions.ts`,
          `${dir}/module.ts`,
          `${dir}/utils.ts`,
          `${dir}/schema.graphql`,
        ].includes(path),
    );
    const legacyNames = new Map<string, Node>();
    for (const path of [
      `${dir}/gen/index.ts`,
      `${dir}/actions.ts`,
      `${dir}/module.ts`,
      `${dir}/utils.ts`,
    ]) {
      if (!input.files.has(path)) continue;
      for (const [name, node] of exportedNames(
        sourceFile(project, input, path),
      )) {
        legacyNames.set(name, node);
      }
    }
    const errorsText = errorsFileText(model.id, version, context.errors);
    if (errorsText !== undefined) written.set(`${dir}/errors.ts`, errorsText);

    const utilsRemoval = removals.get(`${dir}/src/utils.ts`);
    const customUtils =
      utilsRemoval?.kind === "moved" ? utilsRemoval.to : undefined;
    const namesPath = `${dir}/names.ts`;
    const schemaPath = `${dir}/schema.ts`;
    const versionIndex = `${dir}/index.ts`;
    const names = namesFilesText(context, plans, legacyNames, {
      customUtils:
        customUtils === undefined
          ? undefined
          : specifierFor(namesPath, customUtils, "./x.js"),
      latestManifest: version === latest ? manifestName : undefined,
    });
    written.set(schemaPath, names.schema);
    written.set(
      versionIndex,
      versionIndexText(model.name, version, modelPascal, [
        schemaPath,
        namesPath,
        ...(customPath === undefined ? [] : [customPath]),
        ...(hooksNames.length > 0 ? [hooksPath] : []),
      ]),
    );
    const exported = new Map<string, string>([
      ...[...names.provides].map(
        ([name, home]) =>
          [name, home === "schema" ? schemaPath : namesPath] as const,
      ),
      ...hooksNames.map((name) => [name, hooksPath] as const),
      ...customNames.map((name) => [name, customPath!] as const),
    ]);
    const oldName = moduleName(version);
    if (oldName && oldName !== modelPascal) {
      if (exported.has(oldName)) {
        refuse(
          `${dir}/module.ts`,
          1,
          `The module name ${oldName} also names a generated version export.`,
          "Give the document model module a different name before migrating.",
        );
      }
      legacyVersions.set(`${oldName}V${version}`, `${modelPascal}V${version}`);
      exported.set(oldName, namesPath);
      written.set(
        namesPath,
        names.names + `\nexport { ${modelPascal} as ${oldName} };\n`,
      );
    } else {
      written.set(namesPath, names.names);
    }
    versionNames.set(version, exported);
    const missing = [...legacyNames.keys()].filter(
      (name) => !exported.has(name),
    );
    if (missing.length > 0) {
      notes.push(
        `v${version}/index.ts does not export ${missing.join(", ")}, which the generated code of version ${version} did.`,
      );
    }

    for (const path of [...generated, versionIndex]) {
      const homes = new Map<string, string>();
      if (/\.tsx?$/.test(path) && input.files.has(path)) {
        for (const name of exportedNames(
          sourceFile(project, input, path),
        ).keys()) {
          if (context.errors.names.has(name) && path.endsWith("/error.ts")) {
            homes.set(name, `${dir}/errors.ts`);
          } else if (exported.has(name)) {
            homes.set(name, exported.get(name)!);
          }
        }
        // v<N>/index.ts exports everything the version's code exported. A
        // file whose names all moved to one file is that file as a whole, so
        // its mock and its unmock move to the same place.
        if (
          !path.endsWith("/error.ts") &&
          (path === versionIndex || new Set(homes.values()).size !== 1)
        ) {
          homes.set(WHOLE, versionIndex);
        }
      }
      // The version's index.ts keeps every name it exported, so only the
      // model's own files move to the files that declare them.
      removals.set(
        path,
        path === versionIndex
          ? replaced(homes, loadedByModel)
          : replaced(homes),
      );
    }
  }

  // family.ts materializes every version, as the scaffold's index.ts does,
  // and the upgrades take the scaffold's form around the kept transitions.
  // The model's index.ts exports the family and the names the latest
  // version's generated code exported.
  const rootIndex = `${root}/index.ts`;
  const upgradesIndex = `${root}/upgrades/index.ts`;
  const later = versions.slice(1);
  const familyNames = new Set([
    modelPascal,
    manifestName,
    ...versions.map((version) => `${modelPascal}V${version}`),
  ]);
  let manifestAlias = "";
  if (legacyManifest && legacyManifest !== manifestName) {
    if (
      familyNames.has(legacyManifest) ||
      [
        "latestVersion",
        "supportedVersions",
        ...later.map((v) => `v${v}`),
      ].includes(legacyManifest)
    ) {
      refuse(
        manifestPath,
        1,
        `The manifest name ${legacyManifest} also names a family export.`,
        "Give the upgrade manifest a different name before migrating.",
      );
    }
    manifestAlias = `\nexport { ${manifestName} as ${legacyManifest} };\n`;
    familyNames.add(legacyManifest);
  }
  // Old consumers may import BookV2 from document-models/index.ts even
  // when the stored model and its other versions are named Ledger.
  let versionAliases = "";
  for (const [alias, original] of legacyVersions) {
    if (familyNames.has(alias)) {
      refuse(
        familyFile,
        1,
        `The version alias ${alias} also names a family export.`,
        "Give the version or manifest a distinct export name before migrating.",
      );
    }
    familyNames.add(alias);
    versionAliases += `\nexport { ${original} as ${alias} };\n`;
  }
  written.set(
    familyFile,
    modelIndexTemplate(templateArgs, versions, "version") +
      manifestAlias +
      versionAliases,
  );
  // upgrades/index.ts keeps the names it exported besides the manifest.
  const upgradeNames = input.files.has(upgradesIndex)
    ? [...exportedNames(sourceFile(project, input, upgradesIndex)).keys()]
    : [];
  written.set(
    upgradesIndex,
    upgradesIndexText(
      upgradesIndexTemplate(templateArgs, versions),
      upgradeNames,
      later,
    ) + manifestAlias,
  );
  const latestNames = versionNames.get(latest)!;
  const rootNames = input.files.has(rootIndex)
    ? [...exportedNames(sourceFile(project, input, rootIndex)).keys()]
    : [];
  const transitions = rootNames.filter((name) => {
    const transition = /^v(\d+)$/.exec(name);
    return transition !== null && later.includes(Number(transition[1]));
  });
  written.set(
    rootIndex,
    modelIndexText(
      model.name,
      modelPascal,
      latest,
      [...familyNames],
      transitions,
    ),
  );
  const unexported = rootNames.filter(
    (name) =>
      !familyNames.has(name) &&
      !transitions.includes(name) &&
      !latestNames.has(name),
  );
  if (unexported.length > 0) {
    notes.push(
      `${rootIndex} does not export ${unexported.join(", ")}, which it exported before.`,
    );
  }
  for (const path of [
    rootIndex,
    upgradesIndex,
    manifestPath,
    `${root}/upgrades/versions.ts`,
  ]) {
    if (!input.files.has(path)) continue;
    const homes = new Map<string, string>();
    for (const name of exportedNames(sourceFile(project, input, path)).keys()) {
      const transition = /^v(\d+)$/.exec(name);
      if (transition !== null && later.includes(Number(transition[1]))) {
        homes.set(name, `${root}/upgrades/${name}.ts`);
      } else if (name === legacyManifest || /UpgradeManifest$/.test(name)) {
        homes.set(name, path === rootIndex ? familyFile : upgradesIndex);
      } else if (familyNames.has(name) && path === rootIndex) {
        homes.set(name, familyFile);
      } else if (latestNames.has(name)) {
        homes.set(name, latestNames.get(name)!);
      }
    }
    if (path === rootIndex) homes.set(WHOLE, rootIndex);
    if (path === upgradesIndex) homes.set(WHOLE, upgradesIndex);
    // The model's index.ts and upgrades/index.ts keep every name they
    // exported, so only the model's own files move to the files that
    // declare them.
    removals.set(
      path,
      path === rootIndex || path === upgradesIndex
        ? replaced(homes, loadedByModel)
        : replaced(homes),
    );
  }

  for (const reference of input.moduleReferences) {
    const expected = resolveSpecifier(
      original,
      input,
      reference.file,
      reference.specifier,
    );
    const { targets } = reference;
    const removed = (target: string | undefined) =>
      target !== undefined && rewrites(removals.get(target), reference.file);
    if (!targets.some(removed) && !removed(expected)) continue;
    if (
      expected !== undefined &&
      targets.length > 0 &&
      targets.every((target) => target === expected)
    ) {
      continue;
    }
    // The migration resolves the string differently from the project, so it
    // cannot rewrite it. A string that only mentions the path gets a note.
    const target = [expected, ...targets].find(removed)!;
    const uses = reference.uses ?? [
      { kind: "import" as const, line: undefined },
    ];
    const loading = uses.find(
      (use): use is typeof use & { kind: keyof typeof REFERENCE_KINDS } =>
        use.kind !== "other",
    );
    if (loading === undefined) {
      if (!removed(expected)) {
        notes.push(
          stringNote(
            {
              file: reference.file,
              line: uses[0].line ?? 1,
              specifier: reference.specifier,
              target,
            },
            removals.get(target),
            storedFile,
          ),
        );
      }
      continue;
    }
    refuse(
      reference.file,
      loading.line,
      `${REFERENCE_KINDS[loading.kind]} ${literal(reference.specifier)} resolves to ${target}, which the migration ${removals.get(target)?.kind === "moved" ? "moves" : "replaces"}, through a mapping it cannot rewrite, such as the package's own name or a tsconfig path.`,
      target === storedFile
        ? STORED_SPECIFICATION_REPAIR
        : loading.kind === "require"
          ? "Load the names with import from the model's index.ts, which keeps exporting them, then migrate again."
          : loading.kind === "mock"
            ? "Mock the model's index.ts or its v<N>/index.ts, which keep exporting the names, or name the file with a relative path, then migrate again."
            : "Import the names from the model's index.ts or its v<N>/index.ts, which keep exporting them, or name the file with a relative path, then migrate again.",
    );
  }

  // A file the conversion writes replaces only a file it removes; any other
  // file at that path is the project's own.
  const occupied = [...written.keys()].filter(
    (path) => input.files.has(path) && !removals.has(path),
  );
  if (occupied.length > 0) {
    throw new Refused(
      occupied.map((path) => ({
        file: path,
        reason: `${path} exists, and the converted model writes a file there.`,
        repair: "Rename or move the file, then migrate again.",
      })),
    );
  }
  for (const [path, text] of input.files) {
    if (!removals.has(path) && !written.has(path) && !rewritten.has(path)) {
      rewritten.set(path, text);
    }
  }
  const { unresolved, strings } = rewriteImports(
    rewritten,
    input,
    original,
    removals,
  );
  for (const named of strings) {
    notes.push(stringNote(named, removals.get(named.target), storedFile));
  }
  if (unresolved.length > 0) {
    // One refusal per importing declaration, so every affected file is named.
    const byImport = new Map<string, Unresolved[]>();
    for (const entry of unresolved) {
      const key = `${entry.file}:${entry.line}:${entry.from}`;
      byImport.set(key, [...(byImport.get(key) ?? []), entry]);
    }
    throw new Refused(
      [...byImport.values()].map((entries) => {
        const {
          file,
          line,
          from,
          commonJs,
          mocked,
          unmocks,
          unfollowed,
          suffixed,
          sideEffect,
          encoded,
          target,
        } = entries[0];
        if (target === storedFile) {
          return {
            file,
            line,
            reason: `${file} imports ${from}, the stored specification of the model, which the migration removes. The model's definition.ts declares the model instead.`,
            repair: STORED_SPECIFICATION_REPAIR,
          };
        }
        if (encoded) {
          return {
            file,
            line,
            reason: `${file} imports ${from}, which the migration moves or replaces, through a percent-encoded path, which it does not rewrite.`,
            repair:
              "Write the path without percent-encoding, then migrate again.",
          };
        }
        if (sideEffect) {
          return {
            file,
            line,
            reason: `${file} imports ${from} only for its side effects. The migration replaces that file and cannot preserve its initialization separately.`,
            repair:
              "Move the initialization into a helper file that the migration keeps, then import that helper instead.",
          };
        }
        if (suffixed) {
          return {
            file,
            line,
            reason: `${file} imports ${from}, which the migration replaces. Its query or fragment would apply to the file that replaces it, which holds different code.`,
            repair:
              "Import the module without the query or fragment, then migrate again.",
          };
        }
        if (unfollowed) {
          return {
            file,
            line,
            reason: `${file} names ${from} in a string the migration does not follow as a module name, such as a mock target held in a variable, passed through another call or written through a namespace. After the migration it would not name the file it names now.`,
            repair:
              "Name the module directly in an import, export, import() or a vi.mock, vi.doMock, vi.unmock or vi.doUnmock call (or vitest.* or jest.*, imported under any name), then migrate again.",
          };
        }
        if (mocked === "split") {
          return {
            file,
            line,
            reason: `${file} ${unmocks ? "unmocks" : "mocks"} ${from}, and another mock or unmock of that module in the package moves to a different file, because its names now live in more than one file. The unmock would no longer clear the mock.`,
            repair:
              "Mock and unmock the model's index.ts instead of its generated files, or the file each name now lives in, then migrate again.",
          };
        }
        if (mocked === "collides") {
          return {
            file,
            line,
            reason: `${file} ${unmocks ? "unmocks" : "mocks"} ${from}, and another mock or unmock in the package names a different module whose names move to the same file. A test runner keeps one mock per module, and a test's setup files and the test share them, so moving both could drop one.`,
            repair:
              "Mock or unmock the model's index.ts instead of its generated files, replacing every name the tests replace, then migrate again.",
          };
        }
        if (mocked === "unsafe") {
          return {
            file,
            line,
            reason: `${file} mocks ${from}, which the migration replaces. Its names move to a file that also holds other modules' names, or to more than one file, so moving the mock would change what other importers get.`,
            repair:
              "Write the factory as async (importOriginal) => ({ ...(await importOriginal()), name: ... }), replacing only names that module exports (or spread await vi.importActual or jest.requireActual of the same module, directly or through a const read nowhere else), then migrate again.",
          };
        }
        if (commonJs) {
          return {
            file,
            line,
            reason: `${file} loads ${from} with require. The migration removes that file, and the converted model that provides its names now imports document-model, which has no entry require can load.`,
            repair:
              "Load the names with import from an ES module, or move what the file does into code the migration keeps, then migrate again.",
          };
        }
        return {
          file,
          line,
          reason: `${file} imports ${entries.map(({ name }) => name).join(", ")} from ${from}, which the migration removes and nothing else exports.`,
          repair:
            "Import the name from the model's index.ts or its v<N>/index.ts, or move what it does into code the migration keeps, then migrate again.",
        };
      }),
    );
  }

  const after = new Map<string, string>();
  for (const [path, text] of written) after.set(path, text);
  for (const [path, text] of rewritten) after.set(path, text);
  const readers = new Set([
    rootIndex,
    familyFile,
    ...versions.flatMap((version) => [
      `${root}/v${version}/index.ts`,
      `${root}/v${version}/names.ts`,
    ]),
  ]);
  for (const [path, text] of withTypeOnlyModelImports(
    after,
    input,
    rootIndex,
    readers,
  )) {
    after.set(path, text);
  }
  const verbatim = (file: string) => verbatimModuleSyntaxOf(input.files, file);
  const cycle = importCycle(after, input, rootIndex, readers, verbatim);
  if (cycle?.typesOnly === true) {
    const javaScript = !/\.[cm]?tsx?$/.test(cycle.file);
    const stillLoads = javaScript
      ? "a JavaScript import still loads"
      : verbatim(cycle.file) === true
        ? "with verbatimModuleSyntax, which the project sets, the import still loads"
        : "with verbatimModuleSyntax, which ph init projects set and the project may set in a tsconfig ph migrate does not follow, the import would still load";
    refuse(
      cycle.file,
      cycle.line,
      `${cycle.file} reads nothing from ${cycle.from} when it runs, but ${stillLoads} ${cycle.from}. The converted model loads ${cycle.file}, and ${cycle.from} now loads the model, so the import would be a cycle: ${cycle.path.join(" → ")}.`,
      javaScript
        ? "Remove the import if nothing uses it, or take what it gives from the model's own files, then migrate again."
        : "Write it as `import type` (or `export type` for a re-export), or remove it if nothing uses it, then migrate again.",
    );
  } else if (cycle !== undefined) {
    refuse(
      cycle.file,
      cycle.line,
      `${cycle.file} uses ${cycle.name} from ${cycle.from} when it runs. The converted model loads ${cycle.file}, and ${cycle.from} now reads the model, so the import would be a cycle: ${cycle.path.join(" → ")}.`,
      `Import ${cycle.name} only as a type, or take what it gives from the model's own files (its definition, or a helper beside it), then migrate again.`,
    );
  }
  /** The project's text of a kept file, or of a moved file at its old path. */
  const sourceText = (path: string) => {
    for (const [from, removal] of removals) {
      if (removal.kind === "moved" && removal.to === path) {
        return original.get(from);
      }
    }
    return original.get(path);
  };
  const options = formatOptionsOf(original);
  /**
   * The files the migration writes are formatted with the project's oxfmt
   * settings. A file whose imports it rewrote is formatted only when it was
   * formatted before, so a file formatted some other way keeps its formatting.
   */
  const formatted = async (path: string, next: string) => {
    const name = posix.basename(path);
    if (written.has(path)) {
      return formatFileText(
        name,
        withoutUnusedImports(project, path, next),
        options,
      );
    }
    const source = sourceText(path);
    return CODE_FILE.test(path) &&
      source !== undefined &&
      (await formatFileText(name, source, options)) === source
      ? formatFileText(name, next, options)
      : next;
  };
  const files: DocumentModelMigrationFile[] = [];
  for (const path of new Set([...original.keys(), ...after.keys()])) {
    const before = original.get(path) ?? null;
    const next = after.get(path) ?? null;
    if (before === next) continue;
    files.push({
      path,
      before,
      after: next === null ? null : await formatted(path, next),
    });
  }
  files.sort((left, right) => left.path.localeCompare(right.path));
  // A `defineDocumentModel` model stores a module under its key and an operation under
  // its action type.
  const renamedNames = new Set(
    model.specifications.flatMap((specification) =>
      specification.modules.flatMap((module) => [
        ...(moduleKey(module.name) === module.name
          ? []
          : [`${module.name} → ${moduleKey(module.name)}`]),
        ...module.operations.flatMap((operation) => {
          const actionType = constantCase(camelCase(operation.name));
          return actionType === operation.name
            ? []
            : [`${operation.name} → ${actionType}`];
        }),
      ]),
    ),
  );
  if (renamedNames.size > 0) {
    notes.push(
      `A module is now stored under its key and an operation under its action type (${[...renamedNames].slice(0, 3).join(", ")}${renamedNames.size > 3 ? ", …" : ""}); action types do not change, and the documentModel each version's index.ts exports keeps the stored names for code that reads them.`,
    );
  }
  return {
    kind: "converted",
    dirName: input.dirName,
    documentType: model.id,
    versions,
    files,
    notes,
    renamedTypes,
  };
}

const STORED_SPECIFICATION_REPAIR =
  "Read the specification from the documentModel the model's index.ts exports, which holds the same specification (ph model inspect prints it), then migrate again.";

/** How a refusal names each kind of module reference. */
const REFERENCE_KINDS: Readonly<
  Record<Exclude<DocumentModelMigrationReferenceKind, "other">, string>
> = {
  import: "The import of",
  export: "The re-export of",
  "dynamic-import": "The import() of",
  require: "The require of",
  mock: "The mock of",
};

/** The note for a string that names a file the migration removes or moves. */
function stringNote(
  { file, line, specifier, target, movedTo }: NamedString,
  removal: Removal | undefined,
  storedFile: string,
): string {
  if (movedTo !== undefined && removal === undefined) {
    return `${file}:${line} names ${specifier} as a string, which named ${target} from where the file was. The migration moves the file to ${movedTo}, so check what the string is used for.`;
  }
  const homes =
    removal?.kind === "replaced"
      ? [...new Set(removal.homes.values())].sort()
      : [];
  const now =
    removal?.kind === "moved"
      ? `It is now ${removal.to}.`
      : target === storedFile
        ? "The model's definition.ts declares the model instead."
        : removal?.kind === "replaced" && removal.homes.has(WHOLE)
          ? `The names it exported now come from ${removal.homes.get(WHOLE)}.`
          : homes.length > 0
            ? `The names it exported now come from ${homes.join(", ")}.`
            : "";
  return `${file}:${line} names ${specifier} as a string. The migration ${removal?.kind === "moved" ? "moves" : "replaces"} ${target}, so check what the string is used for.${now === "" ? "" : ` ${now}`}`;
}

/** A version's index.ts: the names its generated code exported, from the files that now declare them. */
function versionIndexText(
  modelName: string,
  version: number,
  modelPascal: string,
  files: readonly string[],
): string {
  return `/**
 * Version ${version} of the ${modelName} document model, under the names its
 * generated code exported. ./version.ts declares the version; ../family.ts
 * materializes it as ${modelPascal}V${version}. Written by ph migrate.
 */
${files.map((file) => `export * from "./${posix.basename(file, ".ts")}.js";`).join("\n")}
`;
}

/**
 * The scaffold's upgrades/index.ts, which declares the manifest, with the
 * transitions, `supportedVersions` and `latestVersion` the old file exported.
 */
function upgradesIndexText(
  scaffold: string,
  exported: readonly string[],
  later: readonly number[],
): string {
  const kept = [
    ...exported.filter((name) =>
      later.includes(Number(/^v(\d+)$/.exec(name)?.[1])),
    ),
    ...(exported.includes("supportedVersions") ? ["supportedVersions"] : []),
  ];
  return [
    scaffold,
    ...kept.map((name) => `export { ${name} };`),
    ...(exported.includes("latestVersion")
      ? ["export const latestVersion = latestVersionOf(supportedVersions);"]
      : []),
  ].join("\n");
}

/** The model's index.ts: the family, the upgrade transitions it exported, and the latest version's names. */
function modelIndexText(
  modelName: string,
  modelPascal: string,
  latest: number,
  familyNames: readonly string[],
  transitions: readonly string[],
): string {
  return `/**
 * The ${modelName} document model. Each version is a named export, and
 * ${modelPascal} is the latest one. The names the latest version's generated
 * code exported come from ./v${latest}/index.ts. Written by ph migrate.
 */
export { ${familyNames.join(", ")} } from "./family.js";
${transitions.map((name) => `export { ${name} } from "./upgrades/${name}.js";`).join("\n")}
export * from "./v${latest}/index.js";
`;
}

/**
 * The custom files that loading `starts` loads, following their value
 * imports and re-exports through `<dir>/src/` and project files outside the
 * model.
 */
function customLoads(
  project: Project,
  input: Input,
  root: string,
  dir: string,
  starts: readonly string[],
  /** Follow only imports a compiler keeps: bare, or read as a value. */
  keptOnly = false,
): Set<string> {
  const loaded = new Set<string>();
  const queue = [...starts];
  for (let path = queue.pop(); path !== undefined; path = queue.pop()) {
    if (loaded.has(path) || !input.files.has(path) || !CODE_FILE.test(path)) {
      continue;
    }
    loaded.add(path);
    const file = sourceFile(project, input, path);
    const values = keptOnly ? valueImportNames(file) : undefined;
    for (const declaration of [
      ...file.getImportDeclarations(),
      ...file.getExportDeclarations(),
    ]) {
      const specifier = declaration.getModuleSpecifierValue();
      if (declaration.isTypeOnly() || specifier === undefined) continue;
      if (
        values !== undefined &&
        Node.isImportDeclaration(declaration) &&
        declaration.getImportClause() !== undefined &&
        !importBindings(declaration).some(
          ({ local, isTypeOnly }) => !isTypeOnly && values.has(local.getText()),
        )
      ) {
        continue;
      }
      // A tsconfig path alias such as `scalars/*` usually maps to the same
      // path from the project root.
      const target =
        resolveSpecifier(input.files, input, path, specifier) ??
        (/^[./#]/.test(specifier)
          ? undefined
          : resolveSpecifier(input.files, input, "index.ts", `./${specifier}`));
      if (target !== undefined && !generatedModelFile(root, target)) {
        queue.push(target);
      }
    }
  }
  return loaded;
}

/** The files schema-first codegen generates in a version root besides index.ts and gen/. */
const GENERATED_VERSION_FILES = [
  "actions.ts",
  "module.ts",
  "utils.ts",
  "hooks.ts",
  "schema.graphql",
];

/**
 * Whether `path` is a file schema-first codegen generates for the model at
 * `root`, which the model keeps loading: its index.ts, the upgrade manifest
 * and transitions, and each version root's index.ts, generated files and
 * `gen/`. Anything else under the model, such as `src/`, `tests/` or a custom
 * setup file, is custom code.
 */
function generatedModelFile(root: string, path: string): boolean {
  if (!path.startsWith(`${root}/`)) return false;
  const inside = path.slice(root.length + 1);
  const version = /^v\d+\/(.+)$/.exec(inside)?.[1];
  if (version === undefined) {
    return (
      inside === "index.ts" ||
      /^upgrades\/(?:index|upgrade-manifest|versions|v\d+)\.ts$/.test(inside)
    );
  }
  return (
    version === "index.ts" ||
    version.startsWith("gen/") ||
    GENERATED_VERSION_FILES.includes(version)
  );
}

/** Built-in constructors whose instances hold data and run nothing observable. */
const DATA_CONSTRUCTORS = /^(?:Map|Set|WeakMap|WeakSet|Date|RegExp|URL)$/;

/**
 * The first top-level statement of `file` that runs code when it loads:
 * anything but imports, exports, declarations, and classes and variables
 * whose initializers, base and static members call nothing.
 */
function loadTimeStatement(file: SourceFile): Node | undefined {
  const calm = (node: Node | undefined): boolean => {
    if (node === undefined || runsNothing(node)) return true;
    const value = unwrapExpression(node);
    return (
      Node.isNewExpression(value) &&
      builtIn(value.getExpression().getText()) &&
      value.getArguments().every(literalData)
    );
  };
  /** A data constructor's name that no top-level declaration or import of `file` shadows. */
  const builtIn = (name: string) =>
    DATA_CONSTRUCTORS.test(name) &&
    file.getVariableDeclaration(name) === undefined &&
    file.getClass(name) === undefined &&
    file.getFunction(name) === undefined &&
    file.getEnum(name) === undefined &&
    !file
      .getImportDeclarations()
      .some((declaration) =>
        importBindings(declaration).some(
          ({ local }) => local.getText() === name,
        ),
      );
  // A constructor iterates or converts its argument, which runs the
  // argument's own code unless it is written out as data.
  const literalData = (node: Node): boolean => {
    const value = unwrapExpression(node);
    return Node.isArrayLiteralExpression(value)
      ? value
          .getElements()
          .every((element) => !Node.isSpreadElement(element) && calm(element))
      : Node.isStringLiteral(value) ||
          Node.isNoSubstitutionTemplateLiteral(value) ||
          Node.isNumericLiteral(value) ||
          Node.isRegularExpressionLiteral(value);
  };
  /** Computed keys and defaults in a destructuring pattern run when it is evaluated. */
  const calmBinding = (name: Node) =>
    name.getDescendantsOfKind(SyntaxKind.BindingElement).every((element) => {
      const key = element.getPropertyNameNode();
      return (
        calm(element.getInitializer()) &&
        (key === undefined ||
          !Node.isComputedPropertyName(key) ||
          calm(key.getExpression()))
      );
    });
  const outside = (specifier: string | undefined) =>
    specifier !== undefined && !/^\.\.?\//.test(specifier);
  return file.getStatements().find((statement) => {
    // An import of a module the migration does not follow, such as a
    // package or an import alias, that binds nothing exists only to run
    // that module; so does a re-export of all of it.
    if (Node.isImportDeclaration(statement)) {
      const clause = statement.getImportClause();
      return (
        outside(statement.getModuleSpecifierValue()) &&
        (clause === undefined ||
          (clause.getDefaultImport() === undefined &&
            clause.getNamespaceImport() === undefined &&
            clause.getNamedImports().length === 0))
      );
    }
    if (Node.isExportDeclaration(statement)) {
      return (
        outside(statement.getModuleSpecifierValue()) &&
        statement.getNamespaceExport() === undefined &&
        statement.getNamedExports().length === 0
      );
    }
    if (Node.isEnumDeclaration(statement)) {
      return !statement
        .getMembers()
        .every((member) => calm(member.getInitializer()));
    }
    if (
      Node.isInterfaceDeclaration(statement) ||
      Node.isTypeAliasDeclaration(statement) ||
      Node.isFunctionDeclaration(statement) ||
      Node.isEmptyStatement(statement)
    ) {
      return false;
    }
    if (Node.isModuleDeclaration(statement)) {
      return !statement.hasDeclareKeyword();
    }
    if (Node.isVariableStatement(statement)) {
      return !statement
        .getDeclarations()
        .every(
          (declaration) =>
            calm(declaration.getInitializer()) &&
            calmBinding(declaration.getNameNode()),
        );
    }
    if (Node.isExportAssignment(statement)) {
      return !calm(statement.getExpression());
    }
    if (Node.isClassDeclaration(statement)) {
      return (
        statement.getDecorators().length > 0 ||
        statement.getStaticBlocks().length > 0 ||
        !calm(statement.getExtends()?.getExpression()) ||
        statement.getMembers().some((member) => {
          if (!Node.isPropertyNamed(member)) return false;
          const name = member.getNameNode();
          return (
            Node.isComputedPropertyName(name) && !calm(name.getExpression())
          );
        }) ||
        !statement
          .getStaticProperties()
          .every(
            (member) =>
              !Node.isPropertyDeclaration(member) ||
              calm(member.getInitializer()),
          )
      );
    }
    return true;
  });
}
