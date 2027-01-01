import { assertUnlinkedProjectFile } from "@powerhousedao/shared/clis/real-paths";
import {
  MODEL_PACKAGE_ENTRIES,
  hasCodegenBanner,
} from "@powerhousedao/shared/clis/definition-sources";
import { join } from "node:path";
import { Project, type SourceFile } from "ts-morph";
import { formatSourceFileWithPrettier } from "utils";

const managed = ["indexes", "indexRestrictions", "indexSelectorPrograms"];

function exportsOf(models: SourceFile) {
  return managed.filter((name) =>
    models.getVariableDeclaration(name)?.isExported(),
  );
}

/** Keep the root scaffolds in sync when regeneration starts with an existing models barrel. */
export function packageIndexReexports(projectDir: string) {
  const project = new Project({ skipAddingFilesFromTsConfig: true });
  const models = project.addSourceFileAtPathIfExists(
    join(projectDir, "document-models/index.ts"),
  );
  const names = models ? exportsOf(models) : [];
  return MODEL_PACKAGE_ENTRIES.map(([, specifier]) =>
    names.length
      ? `\nexport { ${names.join(", ")} } from "${specifier}";\n`
      : "",
  );
}

/** Preflight the same codegen-owned files that regeneration will edit. */
export function generatedPackageEntries(project: Project, projectDir: string) {
  const entries: { file: SourceFile; specifier: string }[] = [];
  for (const [path, specifier] of MODEL_PACKAGE_ENTRIES) {
    const fullPath = join(projectDir, path);
    const file =
      project.getSourceFile(fullPath) ??
      project.addSourceFileAtPathIfExists(fullPath);
    if (!file || !hasCodegenBanner(file.getFullText())) continue;
    assertUnlinkedProjectFile(projectDir, path);
    entries.push({ file, specifier });
  }
  return entries;
}

/** Connect loads the package root in a tab and the models barrel in a worker. */
export async function updatePackageIndexExports(
  models: SourceFile,
  projectDir: string,
) {
  const names = exportsOf(models);
  const changed: SourceFile[] = [];
  for (const { file, specifier } of generatedPackageEntries(
    models.getProject(),
    projectDir,
  )) {
    const current = file
      .getExportDeclarations()
      .filter(
        (declaration) =>
          declaration.getModuleSpecifierValue() === specifier &&
          declaration.getNamedExports().length > 0 &&
          declaration
            .getNamedExports()
            .every(
              (value) =>
                !value.getAliasNode() && managed.includes(value.getName()),
            ),
      );
    const before = current.flatMap((declaration) =>
      declaration.getNamedExports().map((value) => value.getName()),
    );
    if (
      names.length === before.length &&
      names.every((name, i) => before[i] === name)
    )
      continue;
    for (const declaration of current) declaration.remove();
    if (names.length)
      file.addExportDeclaration({
        namedExports: names,
        moduleSpecifier: specifier,
      });
    await formatSourceFileWithPrettier(file);
    changed.push(file);
  }
  return changed;
}
