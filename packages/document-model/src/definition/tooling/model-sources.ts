import type { DefinitionDiagnostic } from "@powerhousedao/shared/document-model";
import { DEFINITION_SOURCE_EXTENSION } from "@powerhousedao/shared/clis/definition-sources";
import { pathWithin } from "@powerhousedao/shared/clis/real-paths";
import { readdirSync, realpathSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { compareCodeUnits } from "@powerhousedao/shared/definition/kernel";
import { toolingDiagnostics } from "./diagnostic-codes.js";
import type { DiscoveryResolution } from "./definition-source-resolution.js";
import { describeThrown } from "./structured-diagnostics.js";
import { authoredModelSource, packageSpecifier } from "./model-directories.js";

export type Unreadable = { readonly path: string; readonly error: unknown }[];

export type Entry = {
  readonly name: string;
  /** As spelled under the models directory. */
  readonly path: string;
  readonly real: string;
  readonly isDirectory: boolean;
};

function isSourceFile(name: string): boolean {
  return DEFINITION_SOURCE_EXTENSION.test(name) && !/\.d\.m?ts$/.test(name);
}

const fixtureDirectory = /^(?:__tests__|tests?|examples?|fixtures?)$/;
const fixtureFile = /\.(?:test|spec|stories|example)\.(?:[jt]sx?|m[jt]s)$/;

/**
 * Sorted, with symlinks followed. An entry whose real path cannot be read, or
 * leaves the package, is not the package's and is skipped; a directory that
 * cannot be listed goes to `unreadable`.
 */
export function packageEntries(
  path: string,
  packageRootIdentity: string,
  unreadable: Unreadable,
): Entry[] {
  let names: string[];
  try {
    names = readdirSync(path);
  } catch (error) {
    unreadable.push({ path, error });
    return [];
  }
  return names
    .filter((name) => name !== "node_modules" && !name.startsWith("."))
    .sort(compareCodeUnits)
    .flatMap((name) => {
      const child = join(path, name);
      try {
        const real = realpathSync.native(child);
        if (pathWithin(packageRootIdentity, real) === null) return [];
        const isDirectory = statSync(real).isDirectory();
        return [{ name, path: child, real, isDirectory }];
      } catch {
        return [];
      }
    });
}

/** `visited` holds real directories, so a symlink cycle ends. */
export function sourceFilesUnder(
  directory: Entry,
  packageRootIdentity: string,
  visited: Set<string>,
  unreadable: Unreadable,
): Entry[] {
  if (visited.has(directory.real)) return [];
  visited.add(directory.real);
  return packageEntries(
    directory.path,
    packageRootIdentity,
    unreadable,
  ).flatMap((entry) => {
    if (entry.isDirectory) {
      return fixtureDirectory.test(entry.name)
        ? []
        : sourceFilesUnder(entry, packageRootIdentity, visited, unreadable);
    }
    return isSourceFile(entry.name) && !fixtureFile.test(entry.name)
      ? [entry]
      : [];
  });
}

export function realPathOrSelf(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    return path;
  }
}

export function unreadableDiagnostic(
  packageRoot: string,
  { path, error }: Unreadable[number],
): DefinitionDiagnostic {
  return toolingDiagnostics.create({
    code: "PH-IMPORT-FAILED",
    source: { specifier: packageSpecifier(packageRoot, path) },
    path: [],
    message:
      "This path under the document models directory could not be read, so the scan cannot tell whether it declares a model that no model entry exports.",
    expected: "a readable file or directory",
    received: describeThrown(error),
    repair:
      "Fix the permissions of the path, or move it out of the document models directory.",
  });
}

/** Include dormant declarations, even when no model entry caused an import.
 * Explicit imports through fixture folders still belong to the active graph. */
export function registrationSources(
  {
    packageRoot,
    packageRootIdentity,
    directories,
  }: Pick<
    DiscoveryResolution,
    "packageRoot" | "packageRootIdentity" | "directories"
  >,
  imports: Iterable<string> = [],
) {
  const unreadable: Unreadable = [];
  const imported = new Set<string>();
  for (const file of imports) {
    if (authoredModelSource(packageRootIdentity, file))
      imported.add(realpathSync.native(file));
  }
  const files = directories.flatMap((directory) => {
    if (directory.kind === "invalid") return [];
    const { path, name } = directory;
    const real = realPathOrSelf(path);
    if (pathWithin(packageRootIdentity, real) === null) return [];
    const entries = sourceFilesUnder(
      { name, path, real, isDirectory: true },
      packageRootIdentity,
      new Set(),
      unreadable,
    );
    for (const entry of entries) imported.delete(entry.real);
    for (const file of imported) {
      const relative = pathWithin(real, file);
      if (relative === null) continue;
      entries.push({
        name: basename(file),
        real: file,
        path: join(path, relative),
        isDirectory: false,
      });
      imported.delete(file);
    }
    return entries.map((entry) => ({ entry, directory }));
  });
  return {
    files,
    diagnostics: unreadable.map((entry) =>
      unreadableDiagnostic(packageRoot, entry),
    ),
  };
}
