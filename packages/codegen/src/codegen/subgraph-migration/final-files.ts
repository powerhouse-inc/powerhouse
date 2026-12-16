/** The subgraph's code files as the conversion leaves them. */
import { Project, type SourceFile } from "ts-morph";
import type { Input, SubgraphMigrationFile } from "./context.js";

/**
 * Every code file of `input` with the converted files' new text, and without
 * the files the conversion removes, by path.
 */
export function finalFiles(
  input: Input,
  converted: readonly SubgraphMigrationFile[],
): ReadonlyMap<string, SourceFile> {
  const texts = new Map(input.files);
  for (const file of converted) {
    if (file.after === null) texts.delete(file.path);
    else texts.set(file.path, file.after);
  }
  const project = new Project({ useInMemoryFileSystem: true });
  const files = new Map<string, SourceFile>();
  for (const [path, text] of texts) {
    if (!/\.[cm]?[jt]sx?$/.test(path)) continue;
    files.set(
      path,
      project.createSourceFile(`/${path}`, text, { overwrite: true }),
    );
  }
  return files;
}
