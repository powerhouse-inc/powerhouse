import {
  assertDocumentModelBarrelsWritable,
  assertVersionedDocumentModels,
  type DocumentModelMigration,
  type DocumentModelMigrationFile,
  type DocumentModelMigrationReference,
  migrateDocumentModel,
  migrateRecordFormErrors,
  type RecordFormErrorsMigration,
  regenerateDocumentModelBarrels,
  storedSpecification,
} from "@powerhousedao/codegen";
import { documentModelsDirOf } from "@powerhousedao/codegen/utils";
import {
  assertUnlinkedProjectFile,
  realPathThroughExistingParent,
} from "@powerhousedao/shared/clis/real-paths";
import type {
  DefinitionDiagnostic,
  DocumentModelDefinition,
  DocumentModelModule,
  DocumentModelModuleDefinition,
  DocumentModelOperationDefinition,
  DocumentModelSpecificationDefinition,
  StateDefinition,
} from "@powerhousedao/shared/document-model";
import { camelCase } from "change-case";
import { isLegacyDocumentModelModule } from "document-model";
import {
  discoverDocumentModelDirectories,
  formatDefinitionDiagnostic,
  inspectProjectDefinitions,
} from "document-model/tooling";
import { statSync } from "node:fs";
import { basename, relative, resolve } from "node:path";
import { outdatedDependency } from "./installed-version.js";
import { unifiedDiff } from "./migrate-subgraphs.js";
import { readProjectDefinitions } from "@powerhousedao/codegen/utils";
import { projectModuleReferences } from "./project-module-references.js";
import {
  recordFormModels,
  withoutMigrateAdvice,
  withRecordedErrors,
} from "./record-form-errors.js";
import {
  assertChangesWritable,
  errorText,
  type FileBackup,
  type FileChange,
  readProjectFiles,
  restoreChanges,
  toPosix,
  writeChanges,
} from "./project-files.js";

const SOURCE_FILE = /\.(?:[cm]?[jt]sx?|json|graphql)$/;
export type MigrateDocumentModelsOptions = {
  readonly projectDir: string;
  /** Model directories to convert; empty converts every legacy one. */
  readonly dirs: readonly string[];
  readonly dryRun: boolean;
  /** Renames a type named like a scalar instead of refusing its model. */
  readonly renameConflictingTypes?: boolean;
  readonly out?: (text: string) => void;
};

type Definitions = ReadonlyMap<number, unknown>;

/**
 * `ph migrate --document-models`: converts legacy document models into ones
 * written with `defineDocumentModel`. A model without `<name>.json` is read
 * from its generated code. A directory with one entry module is loaded to
 * tell a legacy model, which it cannot convert, from a converted one. Each
 * converted model is loaded again as `ph model inspect` loads it, and every
 * version must keep the definition it had: the same state, operations,
 * inputs and errors. Otherwise its files are restored. Returns the exit
 * code: 0 when every requested model converted or was already converted, 1
 * otherwise. Throws before any write in a project with 5.x-layout models, so
 * `ph migrate --document-models --subgraphs` converts no subgraph either.
 */
export async function migrateDocumentModels(
  options: MigrateDocumentModelsOptions,
): Promise<0 | 1> {
  const out =
    options.out ?? ((text: string) => void process.stdout.write(text));
  const { projectDir } = options;
  let resolved: { readonly path: string };
  let modelsDir: string;
  try {
    resolved = documentModelsDirOf(projectDir);
    // The source inventory walks regular directories and keys files by
    // their on-disk spelling. Never plan a conversion through a junction.
    assertUnlinkedProjectFile(projectDir, resolved.path);
    modelsDir = toPosix(
      relative(
        realPathThroughExistingParent(projectDir),
        realPathThroughExistingParent(resolved.path),
      ),
    );
  } catch (error) {
    out(`documentModelsDir: ${errorText(error)}\n`);
    return 1;
  }
  assertVersionedDocumentModels(projectDir);
  const directories = new Map(
    discoverDocumentModelDirectories(projectDir, resolved.path).directories.map(
      (directory) => [directory.name, directory] as const,
    ),
  );
  let failed = false;
  const named = options.dirs.length > 0;
  const requested: string[] = [];
  if (!named) {
    for (const [name, { kind }] of directories) {
      if (kind === "stored" || kind === "generated" || kind === "module") {
        requested.push(name);
      }
    }
  }
  for (const dir of options.dirs) {
    const name = basename(dir.replace(/[\\/]+$/, ""));
    // A path names a directory of the models directory, not any directory.
    if (
      /[\\/]/.test(dir.replace(/[\\/]+$/, "")) &&
      resolve(projectDir, dir, "..") !== resolved.path
    ) {
      out(
        `${dir}: not a directory of ${modelsDir}/. Name a model directory, such as ${modelsDir}/${name}.\n`,
      );
      failed = true;
      continue;
    }
    if (!requested.includes(name)) requested.push(name);
  }
  if (requested.length === 0 && !failed) {
    out("No legacy document models to convert.\n");
    return 0;
  }

  const pending: string[] = [];
  /** The directories with one entry module, by the entry's package specifier. */
  const entries = new Map<`./${string}`, string>();
  for (const dirName of requested) {
    const directory = directories.get(dirName);
    if (
      directory === undefined ||
      directory.kind === "none" ||
      directory.kind === "invalid"
    ) {
      out(
        `${modelsDir}/${dirName}: not found. Name a directory of ${modelsDir}/ that holds a document model.\n`,
      );
      failed = true;
    } else if (directory.kind === "module") {
      entries.set(directory.entry, dirName);
    } else {
      pending.push(dirName);
    }
  }
  // A model written with defineDocumentModel whose operations still declare
  // the record form of errors is rewritten to ph.error declarations.
  const rewrites: Extract<
    RecordFormErrorsMigration,
    { kind: "converted" | "refused" }
  >[] = [];
  if (entries.size > 0) {
    const files = readSourceTexts(projectDir);
    for (const [entry, dirName] of [...entries]) {
      let rewrite: RecordFormErrorsMigration;
      try {
        rewrite = await migrateRecordFormErrors({
          documentModelsDir: modelsDir,
          dirName,
          files,
        });
      } catch (error) {
        out(
          `${modelsDir}/${dirName}: not checked. Reading its operation errors failed unexpectedly: ${errorText(error)}\n`,
        );
        entries.delete(entry);
        failed = true;
        continue;
      }
      if (rewrite.kind === "unchanged") continue;
      entries.delete(entry);
      rewrites.push(rewrite);
    }
  }
  // A model with a record does not load, so each file that holds one is read
  // with placeholder errors until the rewrite replaces it.
  const placeheld = new Map(
    rewrites.flatMap((rewrite) =>
      rewrite.kind === "converted" ? [...rewrite.placeheld] : [],
    ),
  );
  if (rewrites.length > 0) {
    const refused = await rewriteRecordForms(
      projectDir,
      modelsDir,
      rewrites,
      placeheld,
      options.dryRun,
      out,
    );
    failed = refused || failed;
  }
  if (entries.size > 0) {
    const refused = await reportEntryModels(
      projectDir,
      modelsDir,
      entries,
      placeheld,
      named,
      out,
    );
    failed = refused || failed;
  }
  if (pending.length === 0) {
    if (!named && !failed && rewrites.length === 0) {
      out("No legacy document models to convert.\n");
    }
    return failed ? 1 : 0;
  }
  // The barrels are regenerated after the models are written, so a barrel
  // codegen would refuse to rewrite stops the run before anything changes.
  try {
    assertChangesWritable(projectDir, [
      { path: "document-models/index.ts" },
      { path: "document-models/document-models.ts" },
      { path: "document-models/upgrade-manifests.ts" },
      { path: "powerhouse.manifest.json" },
    ]);
    assertDocumentModelBarrelsWritable(projectDir);
  } catch (error) {
    out(`No legacy document model was converted. ${errorText(error)}\n`);
    return 1;
  }

  let moduleReferences: readonly DocumentModelMigrationReference[];
  try {
    moduleReferences = projectModuleReferences(projectDir).map((reference) => ({
      file: reference.file,
      specifier: reference.specifier,
      uses: reference.uses,
      targets: reference.targets
        .filter((target) => isFile(resolve(projectDir, target.path)))
        .map((target) => target.path),
    }));
  } catch (error) {
    out(`No legacy document model was converted. ${errorText(error)}\n`);
    return 1;
  }
  const outdated = outdatedDependency(projectDir, "document-model");
  const run: ModelRun = {
    projectDir,
    modelsDir,
    pending,
    renameConflictingTypes: options.renameConflictingTypes ?? false,
    moduleReferences,
    out,
  };
  if (options.dryRun) {
    if (outdated !== undefined) {
      out(`Note: ${outdated} Until then, a real run converts nothing.\n`);
    } else {
      const unloadable = await recordFormModelsAfter(projectDir, placeheld);
      if (unloadable.length > 0) {
        out(
          `Note: A real run converts no legacy document model until the record-form errors of ${unloadable.join(", ")} are rewritten.\n`,
        );
      }
    }
    return (await previewModels(run)) || failed ? 1 : 0;
  }
  if (outdated !== undefined) {
    out(`No legacy document model was converted. ${outdated}\n`);
    return 1;
  }
  return (await convertModels(run)) || failed ? 1 : 0;
}

/**
 * Writes each record-form rewrite, loads the model again and keeps it only
 * when every version has the definition it had, error ids included;
 * otherwise its files are restored. A dry run prints the changes instead.
 * Returns whether a model was not rewritten.
 */
async function rewriteRecordForms(
  projectDir: string,
  modelsDir: string,
  rewrites: readonly Extract<
    RecordFormErrorsMigration,
    { kind: "converted" | "refused" }
  >[],
  placeheld: Map<string, string>,
  dryRun: boolean,
  out: (text: string) => void,
): Promise<boolean> {
  let failed = false;
  const notes = new Set<string>();
  const outdated = outdatedDependency(projectDir, "document-model");
  for (const rewrite of rewrites) {
    const label = `${modelsDir}/${rewrite.dirName}`;
    if (rewrite.kind === "refused") {
      out(`${label}: ${refusalText(rewrite)}\n`);
      failed = true;
      continue;
    }
    const versions = `versions ${rewrite.versions.join(", ")}`;
    if (dryRun) {
      out(
        `${label}: would rewrite the record-form errors of ${rewrite.documentType} (${versions}) to ph.error declarations, if every version keeps its definition and error ids when loaded\n`,
      );
      for (const file of rewrite.files) out(fileDiff(file));
      for (const note of rewrite.notes) notes.add(note);
      continue;
    }
    if (outdated !== undefined) {
      out(`${label}: not rewritten. ${outdated}\n`);
      failed = true;
      continue;
    }
    const text = await rewriteRecordForm(projectDir, label, rewrite, placeheld);
    if (text !== undefined) {
      out(`${label}: ${text}\n`);
      failed = true;
      continue;
    }
    out(
      `${label}: rewrote the record-form errors of ${rewrite.documentType} (${versions}) to ph.error declarations; every version keeps its definition and error ids\n`,
    );
    for (const note of rewrite.notes) notes.add(note);
  }
  if (
    dryRun &&
    outdated !== undefined &&
    rewrites.some((rewrite) => rewrite.kind === "converted")
  ) {
    out(`Note: ${outdated} Until then, a real run rewrites nothing.\n`);
  }
  for (const note of notes) out(`Note: ${note}\n`);
  return failed;
}

/**
 * Writes and verifies one record-form rewrite; returns why it was not kept.
 * The definition it must keep is the model loaded from `placeheld`, with the
 * errors its records declare. A file leaves `placeheld` once it is rewritten.
 */
async function rewriteRecordForm(
  projectDir: string,
  label: string,
  rewrite: Extract<RecordFormErrorsMigration, { kind: "converted" }>,
  placeheld: Map<string, string>,
): Promise<string | undefined> {
  const wanted = [
    {
      dirName: rewrite.dirName,
      documentType: rewrite.documentType,
      versions: rewrite.versions,
    },
  ];
  let before: StoredDefinitions;
  let stored: Definitions;
  try {
    before = await readDefinitions(projectDir, wanted, placeheld);
    stored = new Map(
      [...before.definitions.get(rewrite.dirName)!].map(
        ([version, definition]) => [
          version,
          withRecordedErrors(definition, rewrite.recorded),
        ],
      ),
    );
  } catch (error) {
    return `not rewritten. Loading the model failed: ${errorText(error)}`;
  }
  const unread = rewrite.versions.filter((version) => !stored.has(version));
  if (
    unread.length > 0 &&
    before.diagnostics
      .filter(({ severity }) => severity === "error")
      .every(
        ({ code, source }) =>
          code === "PH-INSPECT-SELECTION-UNKNOWN" ||
          (code === "PH-PKG-DEFINITION-UNREGISTERED" &&
            unread.some((version) =>
              source?.specifier.startsWith(`./${label}/v${version}/`),
            )),
      )
  ) {
    return `not rewritten. ${label} does not export version ${unread.join(", ")} of ${rewrite.documentType}, so the rewrite could not be checked. Export it from ${label}/index.ts, or rewrite its records by hand, then migrate again.`;
  }
  if (unread.length > 0) {
    return `not rewritten. Version ${unread.join(", ")} of ${rewrite.documentType} could not be loaded without its recorded errors, so the rewrite could not be checked:\n${indented(modelErrors(before.diagnostics, label).map((problem) => withoutMigrateAdvice(problem, label)))}`;
  }
  let backup: FileBackup;
  try {
    assertChangesWritable(projectDir, rewrite.files);
    backup = writeChanges(projectDir, rewrite.files);
  } catch (error) {
    return `not rewritten; its files are unchanged. Writing them failed: ${errorText(error)}`;
  }
  for (const path of rewrite.placeheld.keys()) placeheld.delete(path);
  let verification: Verification;
  try {
    verification = await verify(
      projectDir,
      rewrite.documentType,
      stored,
      before.diagnostics,
      { sameErrorIds: true, sources: placeheld },
    );
  } catch (error) {
    verification = {
      ok: false,
      reason: `Checking the rewritten model failed: ${errorText(error)}`,
    };
  }
  if (!verification.ok) {
    restoreChanges(projectDir, backup);
    for (const [path, text] of rewrite.placeheld) placeheld.set(path, text);
    return `not rewritten; its files are restored. ${verification.reason}`;
  }
  return undefined;
}

/**
 * Whether `path` is a file. A string literal is read as a possible module
 * path, and a path no file system can spell, too long or holding a NUL
 * byte, names no file. Any other error stops the run.
 */
function isFile(path: string): boolean {
  try {
    return statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    if (code === "ENAMETOOLONG" || code === "ERR_INVALID_ARG_VALUE") {
      return false;
    }
    throw error;
  }
}

type ModelRun = {
  readonly moduleReferences: readonly DocumentModelMigrationReference[];
  readonly projectDir: string;
  readonly modelsDir: string;
  readonly pending: readonly string[];
  readonly renameConflictingTypes: boolean;
  readonly out: (text: string) => void;
};

/**
 * Imports the entry of each directory with one entry module and reports the
 * ones that export a legacy document model: such a directory has no
 * `<name>.json` and no generated code, as when the model is written by hand,
 * so the conversion has nothing to read it from. A named directory whose
 * models are already converted, or whose entry exports none, is reported
 * too. Returns whether one was reported as not converted.
 */
async function reportEntryModels(
  projectDir: string,
  modelsDir: string,
  entries: ReadonlyMap<`./${string}`, string>,
  placeheld: ReadonlyMap<string, string>,
  named: boolean,
  out: (text: string) => void,
): Promise<boolean> {
  type Exported =
    | { readonly ok: true; readonly models: number; readonly legacy: string[] }
    | { readonly ok: false; readonly error: string };
  let exported: ReadonlyMap<string, Exported>;
  try {
    exported = await readProjectDefinitions(
      projectDir,
      async (_project, modules) => {
        const result = new Map<string, Exported>();
        for (const [entry, dirName] of entries) {
          try {
            const found = { models: 0, legacy: new Set<string>() };
            exportedModels(await modules.importModule(entry), found);
            result.set(dirName, {
              ok: true,
              models: found.models,
              legacy: [...found.legacy],
            });
          } catch (error) {
            result.set(dirName, { ok: false, error: errorText(error) });
          }
        }
        return result;
      },
      { allowMissingConfig: true, sources: placeheld },
    );
  } catch (error) {
    out(
      `${[...entries.values()].map((dirName) => `${modelsDir}/${dirName}`).join(", ")}: not checked. Loading the project failed: ${errorText(error)}\n`,
    );
    return true;
  }
  let refused = false;
  for (const [entry, dirName] of entries) {
    const label = `${modelsDir}/${dirName}`;
    const file = entry.slice(2);
    const found = exported.get(dirName)!;
    if (!found.ok) {
      out(
        `${label}: not checked. Loading ${file} failed: ${withoutMigrateAdvice(found.error, label)}\n`,
      );
      refused = true;
    } else if (found.legacy.length > 0) {
      out(
        `${label}: not converted\n  ${file}: It exports ${found.legacy.join(", ")}, a legacy document model with no ${dirName}.json and no generated code, such as one written by hand. ph migrate converts a legacy document model from the code ph generate wrote for it, one reducer per operation.\n    Write the model with defineDocumentModel, keeping its document type, state and operations. If it comes from a package, upgrade that package instead.\n`,
      );
      refused = true;
    } else if (named && found.models === 0) {
      out(
        `${label}: not converted. ${file} exports no document model. Run ph model check to see why.\n`,
      );
      refused = true;
    } else if (named) {
      out(`${label}: not a legacy document model; nothing to convert\n`);
    }
  }
  return refused;
}

/**
 * Counts the document models `value` holds, itself or in its plain arrays and
 * records, as a model directory's entry exports them, and collects the
 * document types of the legacy ones: those without a `definition`.
 */
function exportedModels(
  value: unknown,
  found: { models: number; readonly legacy: Set<string> },
  seen = new Set<object>(),
): void {
  if (typeof value !== "object" || value === null || seen.has(value)) return;
  seen.add(value);
  const record = value as Record<string, unknown>;
  const documentModel = record.documentModel as
    | { readonly global?: { readonly id?: unknown } }
    | undefined;
  if (
    typeof record.reducer === "function" &&
    typeof documentModel?.global?.id === "string"
  ) {
    found.models++;
    if (isLegacyDocumentModelModule(value as DocumentModelModule)) {
      found.legacy.add(documentModel.global.id);
    }
    return;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  if (
    !Array.isArray(value) &&
    prototype !== Object.prototype &&
    prototype !== null
  ) {
    return;
  }
  for (const entry of Object.values(record)) {
    exportedModels(entry, found, seen);
  }
}

/**
 * The models that would still not load for a record after the rewrites of
 * `placeheld`. A project that does not load is left for the real run to report.
 */
async function recordFormModelsAfter(
  projectDir: string,
  placeheld: ReadonlyMap<string, string>,
): Promise<string[]> {
  try {
    return await readProjectDefinitions(
      projectDir,
      ({ diagnostics }) => recordFormModels(diagnostics),
      { sources: placeheld },
    );
  } catch {
    return [];
  }
}

/** `--dry-run`: prints what each conversion would write. Returns whether one was refused. */
async function previewModels(run: ModelRun): Promise<boolean> {
  const { out } = run;
  let files = readSourceTexts(run.projectDir);
  let refused = false;
  const notes = new Set<string>();
  for (const dirName of run.pending) {
    const label = `${run.modelsDir}/${dirName}`;
    let migration: DocumentModelMigration;
    try {
      migration = await migrateDocumentModel({
        documentModelsDir: run.modelsDir,
        dirName,
        files,
        moduleReferences: run.moduleReferences,
        renameConflictingTypes: run.renameConflictingTypes,
      });
      if (migration.kind === "converted") {
        assertChangesWritable(run.projectDir, migration.files);
      }
    } catch (error) {
      out(
        `${label}: would not convert. The conversion failed unexpectedly: ${errorText(error)}\n`,
      );
      refused = true;
      continue;
    }
    if (migration.kind !== "converted") {
      out(`${label}: ${refusalText(migration)}\n`);
      refused = true;
      continue;
    }
    out(
      `${label}: would convert ${migration.documentType} (versions ${migration.versions.join(", ")}), if the converted model keeps its definition when loaded\n`,
    );
    for (const file of migration.files) out(fileDiff(file));
    for (const note of migration.notes) notes.add(note);
    files = applied(files, migration.files);
  }
  for (const note of notes) out(`Note: ${note}\n`);
  return refused;
}

/**
 * Converts each model, writes it, loads it again and keeps it only when every
 * version has its stored definition; then regenerates the barrels. Returns
 * whether a model was not converted.
 */
async function convertModels(run: ModelRun): Promise<boolean> {
  const { projectDir, out } = run;
  let files = readSourceTexts(projectDir);
  let before: StoredDefinitions;
  try {
    before = await storedDefinitions(
      projectDir,
      run.modelsDir,
      run.pending,
      files,
    );
  } catch (error) {
    out(
      `No legacy document model was converted. Reading their stored definitions failed: ${errorText(error)}\n`,
    );
    return true;
  }
  // The barrels are regenerated from every model, so one that cannot load
  // stops the run while the project is whole.
  const unloadable = recordFormModels(before.diagnostics);
  if (unloadable.length > 0) {
    out(
      `No legacy document model was converted. The document-models barrels are regenerated from every model, and ${unloadable.join(", ")} cannot load while its operations declare their errors as a record. Rewrite them first, with ph migrate --document-models or by hand.\n`,
    );
    return true;
  }
  let failed = false;
  const converted = new Set<string>();
  const notes = new Set<string>();
  for (const dirName of run.pending) {
    const label = `${run.modelsDir}/${dirName}`;
    let outcome: ModelOutcome;
    try {
      outcome = await convertModel(run, dirName, files, before);
    } catch (error) {
      outcome = {
        ok: false,
        text: `not converted; its files are unchanged. The conversion failed unexpectedly: ${errorText(error)}`,
      };
    }
    if (!outcome.ok) {
      out(`${label}: ${outcome.text}\n`);
      failed = true;
      continue;
    }
    const { migration } = outcome;
    files = applied(files, migration.files);
    out(
      `${label}: converted ${migration.documentType} (versions ${migration.versions.join(", ")}); every version keeps its definition\n`,
    );
    for (const note of migration.notes) notes.add(note);
    converted.add(dirName);
  }
  for (const note of notes) out(`Note: ${note}\n`);
  if (converted.size > 0) {
    try {
      const changed = await regenerateDocumentModelBarrels(
        projectDir,
        converted,
      );
      if (changed.length > 0) {
        out(`Regenerated ${changed.join(", ")}.\n`);
      }
    } catch (error) {
      out(
        `The converted models are written, but the document-models barrels could not be regenerated: ${errorText(error)}\nFix that, then run ph generate document-model --dir ${[...converted][0]}.\n`,
      );
      failed = true;
    }
  }
  return failed;
}

type ModelOutcome =
  | {
      readonly ok: true;
      readonly migration: Extract<
        DocumentModelMigration,
        { kind: "converted" }
      >;
    }
  | { readonly ok: false; readonly text: string };

/** Converts, writes and verifies one model, restoring its files when it fails. */
async function convertModel(
  run: ModelRun,
  dirName: string,
  files: ReadonlyMap<string, string>,
  before: StoredDefinitions,
): Promise<ModelOutcome> {
  const migration = await migrateDocumentModel({
    documentModelsDir: run.modelsDir,
    dirName,
    files,
    moduleReferences: run.moduleReferences,
    renameConflictingTypes: run.renameConflictingTypes,
  });
  if (migration.kind !== "converted") {
    return { ok: false, text: refusalText(migration) };
  }
  const stored = before.definitions.get(dirName);
  const unread = migration.versions.filter(
    (version) => stored?.has(version) !== true,
  );
  if (stored === undefined || unread.length > 0) {
    return {
      ok: false,
      text: `not converted. Version ${unread.join(", ")} of its stored definition could not be read, so the conversion could not be checked. Run ph model check to see why.`,
    };
  }
  let backup: FileBackup;
  try {
    backup = writeChanges(run.projectDir, migration.files);
  } catch (error) {
    return {
      ok: false,
      text: `not converted; its files are restored. Writing them failed: ${errorText(error)}`,
    };
  }
  let verification: Awaited<ReturnType<typeof verify>>;
  try {
    verification = await verify(
      run.projectDir,
      migration.documentType,
      renameTypes(stored, migration.renamedTypes),
      before.diagnostics,
    );
  } catch (error) {
    verification = {
      ok: false,
      reason: `Checking the converted model failed: ${errorText(error)}`,
    };
  }
  if (!verification.ok) {
    restoreChanges(run.projectDir, backup);
    return {
      ok: false,
      text: `not converted; its files are restored. ${verification.reason}`,
    };
  }
  return { ok: true, migration };
}

/** The package's source files as text, by project-relative POSIX path. */
function readSourceTexts(projectDir: string): Map<string, string> {
  return new Map(
    [...readProjectFiles(projectDir, SOURCE_FILE)].map(([path, bytes]) => [
      path,
      bytes.toString("utf8"),
    ]),
  );
}

function applied(
  files: ReadonlyMap<string, string>,
  changes: readonly DocumentModelMigrationFile[],
): Map<string, string> {
  const next = new Map(files);
  for (const file of changes) {
    if (file.after === null) next.delete(file.path);
    else next.set(file.path, file.after);
  }
  return next;
}

type StoredDefinitions = {
  readonly definitions: ReadonlyMap<
    string,
    ReadonlyMap<number, DocumentModelDefinition>
  >;
  /** What the project reported before anything was written. */
  readonly diagnostics: readonly DefinitionDiagnostic[];
};

/**
 * The stored versions of each model, read before anything is written. The
 * project loader reads a legacy document model only from its `<name>.json`,
 * so a model without one gets the file rebuilt from its generated code for
 * this read, and removed again after it.
 */
async function storedDefinitions(
  projectDir: string,
  modelsDir: string,
  dirNames: readonly string[],
  files: ReadonlyMap<string, string>,
): Promise<StoredDefinitions> {
  const rebuilt: FileChange[] = [];
  const wanted = dirNames.flatMap((dirName) => {
    const specification = storedSpecification(files, modelsDir, dirName);
    if (specification.kind !== "stored" && specification.kind !== "generated") {
      // The migration refuses a model it cannot read the specification of, and says why.
      return [];
    }
    if (specification.kind === "generated") {
      rebuilt.push({
        path: `${modelsDir}/${dirName}/${dirName}.json`,
        after: specification.text,
      });
    }
    try {
      const stored = JSON.parse(specification.text) as {
        id: string;
        specifications: { version: number }[];
      };
      return [
        {
          dirName,
          documentType: stored.id,
          versions: stored.specifications.map(({ version }) => version),
        },
      ];
    } catch {
      // The migration refuses a specification that is not JSON, and says why.
      return [];
    }
  });
  const backup = writeChanges(projectDir, rebuilt);
  try {
    return await readDefinitions(projectDir, wanted);
  } finally {
    restoreChanges(projectDir, backup);
  }
}

/** Loads the project and reads each wanted version of each model, with the errors the project reports. */
function readDefinitions(
  projectDir: string,
  wanted: readonly {
    readonly dirName: string;
    readonly documentType: string;
    readonly versions: readonly number[];
  }[],
  sources?: ReadonlyMap<string, string>,
): Promise<StoredDefinitions> {
  return readProjectDefinitions(
    projectDir,
    (project) => {
      const result = new Map<string, Map<number, DocumentModelDefinition>>();
      const diagnostics: DefinitionDiagnostic[] = [];
      for (const { dirName, documentType, versions } of wanted) {
        const definitions = new Map<number, DocumentModelDefinition>();
        for (const version of versions) {
          const report = inspectProjectDefinitions(project, {
            selection: { documentType, version },
          });
          if (report.definition !== undefined) {
            definitions.set(version, report.definition);
          }
          diagnostics.push(...report.diagnostics);
        }
        result.set(dirName, definitions);
      }
      return { definitions: result, diagnostics };
    },
    { sources },
  );
}

/**
 * What identifies an error across two loads of the project. Every failed
 * import has the same message, so the file it names tells two apart.
 */
const errorKey = ({ code, source, message, repair }: DefinitionDiagnostic) =>
  [code, source?.specifier, message, repair].join("\n");

/** The errors as `ph model check` prints them: the model's own, or every one when it has none. */
function modelErrors(
  diagnostics: readonly DefinitionDiagnostic[],
  modelDir: string,
): string[] {
  const errors = diagnostics.filter(({ severity }) => severity === "error");
  const own = errors.filter(({ source }) =>
    source?.specifier.startsWith(`./${modelDir}/`),
  );
  return [
    ...new Set((own.length > 0 ? own : errors).map(formatDefinitionDiagnostic)),
  ];
}

const indented = (lines: readonly string[]) =>
  lines.map((line) => `  ${line}`).join("\n");

type Verification =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string };

/**
 * The stored definitions with the types the conversion renamed off a
 * scalar's name renamed too, so the comparison expects the new names. The
 * stored definition also lists the scalar the type's name collided with,
 * which the converted model no longer names.
 */
function renameTypes(
  definitions: Definitions,
  renamed: readonly { version: number; from: string; to: string }[],
): Definitions {
  if (renamed.length === 0) return definitions;
  const result = new Map<number, unknown>();
  for (const [version, definition] of definitions) {
    const names = new Map(
      renamed
        .filter((entry) => entry.version === version)
        .map(({ from, to }) => [from, to] as const),
    );
    // A type is named by `name` in its definition and in every reference;
    // unions and interfaces list members and implemented types by name.
    const walk = (value: unknown, key?: string): unknown => {
      if (key === "scalars" && Array.isArray(value)) {
        return value.filter(
          (scalar) =>
            !(
              isRecord(scalar) &&
              typeof scalar.name === "string" &&
              names.has(scalar.name)
            ),
        );
      }
      if (Array.isArray(value)) {
        return value.map((item) =>
          (key === "members" || key === "implements") &&
          typeof item === "string"
            ? (names.get(item) ?? item)
            : walk(item),
        );
      }
      if (!isRecord(value)) return value;
      return Object.fromEntries(
        Object.entries(value).map(([entryKey, entry]) => [
          entryKey,
          entryKey === "name" &&
          typeof entry === "string" &&
          typeof value.kind === "string"
            ? (names.get(entry) ?? entry)
            : walk(entry, entryKey),
        ]),
      );
    };
    result.set(version, walk(definition));
  }
  return result;
}

/**
 * Loads the converted model and compares each version with its stored
 * definition, and with `sameErrorIds` the ids of its errors too.
 */
async function verify(
  projectDir: string,
  documentType: string,
  expected: Definitions,
  before: readonly DefinitionDiagnostic[],
  options: {
    readonly sameErrorIds?: boolean;
    readonly sources?: ReadonlyMap<string, string>;
  } = {},
): Promise<Verification> {
  const known = new Set(
    before.filter(({ severity }) => severity === "error").map(errorKey),
  );
  let actual: ReadonlyMap<number, unknown>;
  let problems: readonly string[];
  try {
    [actual, problems] = await readProjectDefinitions(
      projectDir,
      (project) => {
        const definitions = new Map<number, unknown>();
        const errors: string[] = [];
        for (const version of expected.keys()) {
          const report = inspectProjectDefinitions(project, {
            selection: { documentType, version },
          });
          if (report.definition !== undefined) {
            definitions.set(version, report.definition);
          }
          for (const diagnostic of report.diagnostics) {
            // Errors the project had before, such as another model's, are not this conversion's.
            if (
              diagnostic.severity !== "error" ||
              known.has(errorKey(diagnostic))
            ) {
              continue;
            }
            errors.push(
              formatDefinitionDiagnostic(diagnostic).replaceAll(
                projectDir,
                ".",
              ),
            );
          }
        }
        return [definitions, errors] as const;
      },
      { sources: options.sources },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      reason: `The converted model does not load: ${message.replaceAll(projectDir, ".")}`,
    };
  }
  if (problems.length > 0) {
    return {
      ok: false,
      reason: `The converted model does not pass ph model check:\n${indented([...new Set(problems)])}`,
    };
  }
  for (const [version, stored] of expected) {
    const converted = actual.get(version);
    if (converted === undefined) {
      return {
        ok: false,
        reason: `The converted model exports no version ${version} of ${documentType}.`,
      };
    }
    const differences = [
      ...definitionDifferences(stored, converted),
      ...(options.sameErrorIds === true
        ? errorIdDifferences(stored, converted)
        : []),
    ];
    if (differences.length > 0) {
      return {
        ok: false,
        reason: `Version ${version} of the converted model has a different definition:\n${indented(differences.slice(0, 20))}`,
      };
    }
  }
  return { ok: true };
}

/**
 * What a stored definition and the converted one differ in. IDs, the
 * stored names of modules and operations, the reducer and template text, and
 * the GraphQL text a schema-first model keeps derive from the authoring
 * style, so they are not compared. The model, every named type (operation
 * inputs included), the state roots and initial values, and each operation's
 * key, action type, scope, input and errors are.
 */
export function definitionDifferences(
  stored: unknown,
  converted: unknown,
): string[] {
  const differences: string[] = [];
  const walk = (left: unknown, right: unknown, path: string) => {
    if (differences.length >= 50) return;
    if (Array.isArray(left) && Array.isArray(right)) {
      if (left.length !== right.length) {
        differences.push(
          `${path}: ${left.length} entries stored, ${right.length} converted`,
        );
      }
      for (
        let index = 0;
        index < Math.min(left.length, right.length);
        index++
      ) {
        walk(left[index], right[index], `${path}[${index}]`);
      }
      return;
    }
    if (isRecord(left) && isRecord(right)) {
      for (const key of new Set([
        ...Object.keys(left),
        ...Object.keys(right),
      ])) {
        walk(left[key], right[key], path === "" ? key : `${path}.${key}`);
      }
      return;
    }
    if (JSON.stringify(left) !== JSON.stringify(right)) {
      differences.push(
        `${path}: stored ${JSON.stringify(left)}, converted ${JSON.stringify(right)}`,
      );
    }
  };
  walk(canonical(stored), canonical(converted), "");
  return differences;
}

/**
 * The error ids of two definitions that differ, operation by operation. An id
 * derives from the module, operation and error keys, so a rewrite that keeps
 * every compared definition can still change it.
 */
export function errorIdDifferences(
  stored: unknown,
  converted: unknown,
): string[] {
  const ids = (definition: unknown) =>
    records(isRecord(definition) ? definition.specifications : []).flatMap(
      (specification) =>
        records(specification.modules).flatMap((module) =>
          records(module.operations).flatMap((operation) =>
            records(operation.errors).map(
              (error) =>
                [
                  `${String(module.key)}.${String(operation.key)}.${String(error.name)}`,
                  error.id,
                ] as const,
            ),
          ),
        ),
    );
  const before = new Map(ids(stored));
  const after = new Map(ids(converted));
  return [...new Set([...before.keys(), ...after.keys()])].flatMap((key) =>
    before.get(key) === after.get(key)
      ? []
      : [
          `error id of ${key}: stored ${JSON.stringify(before.get(key))}, converted ${JSON.stringify(after.get(key))}`,
        ],
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The records of a list, or none when it is not one. */
function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

/** Empty text and null both mean "none" in a stored model. */
const text = (value: unknown): unknown => (value === "" ? null : value);

/** Members whose empty text means none, as the stored format writes it. */
const TEXT_KEYS = new Set(["description", "deprecated", "template"]);

/** `value` with empty text read as none, and without `keys`, at any depth. */
function normalized(value: unknown, keys: readonly string[] = []): unknown {
  if (Array.isArray(value)) return value.map((item) => normalized(item, keys));
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !keys.includes(key))
      .map(([key, entry]) => [
        key,
        TEXT_KEYS.has(key) ? text(entry) : normalized(entry, keys),
      ]),
  );
}

/**
 * How one member of a definition is compared: `ignore` leaves it out, a
 * function maps it to what is compared. The tables are exhaustive over the
 * definition types, so a member added to them must be classified here; a
 * member the loaded definition has and a table lacks is compared as is.
 */
type Rule = "ignore" | ((value: unknown) => unknown);
type Rules<T> = { readonly [Key in keyof Required<T>]: Rule };

const same = (value: unknown) => normalized(value);
const exampleValues = (value: unknown) =>
  records(value).map((example) => example.value);

function compared<T>(value: unknown, rules: Rules<T>): unknown {
  if (!isRecord(value)) return value;
  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    const rule = (rules as Readonly<Record<string, Rule | undefined>>)[key];
    if (rule === "ignore") continue;
    result[key] = (rule ?? same)(entry);
  }
  return result;
}

const STATE_RULES: Rules<StateDefinition> = {
  root: same,
  initialValue: (value) => value ?? {},
  examples: exampleValues,
  unknownKeys: same,
  // The GraphQL and JSON text the state is materialized from.
  materialized: "ignore",
};

const OPERATION_RULES: Rules<DocumentModelOperationDefinition> = {
  id: "ignore",
  // The stored operation name; the key and action type derive from it.
  name: "ignore",
  key: same,
  description: text,
  actionType: same,
  creatorKey: same,
  scope: same,
  // Compared among the specification's types.
  input: (value) => (isRecord(value) ? value.name : null),
  errors: (value) => normalized(value, ["id", "key"]),
  examples: exampleValues,
  template: "ignore",
  reducer: "ignore",
};

const MODULE_RULES: Rules<DocumentModelModuleDefinition> = {
  id: "ignore",
  // The stored module name. The converted key is that name where it can be a
  // key; the stored definition's key is its camelCase.
  name: "ignore",
  key: (value) => (typeof value === "string" ? camelCase(value) : value),
  description: text,
  operations: (value) =>
    records(value).map((operation) => compared(operation, OPERATION_RULES)),
};

/** The named types of a specification, operation inputs included, by name. */
function namedTypes(specification: Record<string, unknown>): unknown {
  const types = new Map<string, unknown>();
  const add = (type: unknown) => {
    if (isRecord(type) && typeof type.name === "string") {
      types.set(type.name, normalized(type, ["key"]));
    }
  };
  for (const type of records(specification.types)) add(type);
  for (const module of records(specification.modules)) {
    for (const operation of records(module.operations)) add(operation.input);
  }
  return Object.fromEntries(
    [...types].sort(([left], [right]) => left.localeCompare(right)),
  );
}

const SPECIFICATION_RULES: Rules<DocumentModelSpecificationDefinition> = {
  version: same,
  changeLog: same,
  scalars: same,
  // The GraphQL text a schema-first model keeps.
  graphQLCompatibility: "ignore",
  types: "ignore",
  state: (value) =>
    isRecord(value)
      ? {
          global: compared(value.global, STATE_RULES),
          local: compared(value.local, STATE_RULES),
        }
      : value,
  modules: (value) =>
    records(value).map((module) => compared(module, MODULE_RULES)),
};

const DEFINITION_RULES: Rules<DocumentModelDefinition> = {
  kind: same,
  formatVersion: same,
  // How identities and serialization derive differs by authoring style.
  compatibility: (value) =>
    isRecord(value) ? { scalarCoercion: value.scalarCoercion } : value,
  model: same,
  specifications: (value) =>
    records(value).map((specification) => {
      const result = compared(specification, SPECIFICATION_RULES);
      return isRecord(result)
        ? { ...result, types: namedTypes(specification) }
        : result;
    }),
};

/** The parts of a definition both authoring styles must agree on. */
function canonical(definition: unknown): unknown {
  return compared(definition, DEFINITION_RULES);
}

function fileDiff(file: DocumentModelMigrationFile): string {
  if (file.after === null)
    return `--- a/${file.path}\n+++ /dev/null\n(deleted)\n`;
  return unifiedDiff({
    path: file.path,
    before: file.before,
    after: file.after,
  });
}

function refusalText(migration: {
  readonly refusals: Extract<
    DocumentModelMigration,
    { kind: "refused" }
  >["refusals"];
}): string {
  return `not converted\n${migration.refusals
    .map(
      ({ file, line, reason, repair }) =>
        `  ${file}${line === undefined ? "" : `:${line}`}: ${reason}\n    ${repair}`,
    )
    .join("\n")}`;
}
