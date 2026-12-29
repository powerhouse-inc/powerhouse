/** Removes the scaffold files a legacy subgraph never used. */
import { Node, type SourceFile } from "ts-morph";
import {
  dirnameOf,
  type Input,
  readerTargets,
  type SubgraphMigrationFile,
} from "./context.js";

/** A comment's words, without its markers and layout. */
const words = (text: string) =>
  text
    .replace(/\/\*+|\*+\/|^\s*\*/gm, " ")
    .replace(/\s+/g, " ")
    .trim();

const SCAFFOLD_LIB = words(`/**
 * This is a scaffold file meant for customization.
 * Delete the file and run the code generator again to have it reset
 */`);

/**
 * `lib.ts` as `ph generate subgraph` used to write it, when no file of the project
 * reads it: the conversion's files as they end up, the directory's other
 * files, and the readers outside the directory.
 */
export function unusedScaffoldLib(
  input: Input,
  final: ReadonlyMap<string, SourceFile>,
): SubgraphMigrationFile | undefined {
  const path = `${input.dir}/lib.ts`;
  const text = input.files.get(path);
  if (text === undefined || words(text) !== SCAFFOLD_LIB) return undefined;
  if (input.importedFromOutside?.has(path) ?? false) return undefined;
  for (const [reader, file] of final) {
    if (reader === path) continue;
    const reads = file
      .getDescendants()
      .some(
        (node) =>
          (Node.isStringLiteral(node) ||
            Node.isNoSubstitutionTemplateLiteral(node)) &&
          readerTargets(
            input.files,
            dirnameOf(reader),
            node.getLiteralValue(),
          ).includes(path),
      );
    if (reads) return undefined;
  }
  return { path, before: text, after: null };
}
