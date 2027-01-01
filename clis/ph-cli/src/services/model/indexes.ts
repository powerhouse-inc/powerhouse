import {
  reviewProjectIndexes,
  type IndexReview,
  type IndexReviewOptions,
  type ProjectDefinitions,
} from "document-model/tooling";
import type { IndexSelectorProgram } from "document-model";
import { resolve } from "node:path";

export async function prepareIndexReview(
  project: ProjectDefinitions,
  options: IndexReviewOptions,
): Promise<IndexReview> {
  const diagnostics = [...(options.diagnostics ?? [])];
  const programs: IndexSelectorProgram[] = [];
  const compiled = new Set<string>();
  let failed = false;
  for (const { id, declaration, plan } of project.indexDeclarations?.plans ??
    []) {
    if (id.length !== 3 || !("selector" in plan)) continue;
    const entry = resolve(project.packageRoot, declaration.specifier);
    const key = JSON.stringify([entry, id[0], id[1]]);
    if (compiled.has(key)) continue;
    compiled.add(key);
    const { compileIndexSelectors } = await import("@powerhousedao/codegen");
    const result = compileIndexSelectors({
      entry,
      documentType: id[0],
      version: id[1],
    });
    programs.push(...result.programs);
    diagnostics.push(...result.diagnostics);
    if (result.diagnostics.some((issue) => issue.severity === "error"))
      failed = true;
  }
  if (!failed && programs.length) {
    const { checkIndexSelectorEntry } = await import("@powerhousedao/codegen");
    const issue = checkIndexSelectorEntry(
      project.packageRoot,
      options.release === true,
    );
    if (issue) {
      diagnostics.push(issue);
      failed = true;
    }
  }
  if (failed)
    return {
      profile: options.release ? "release" : "edit",
      diagnostics,
      changes: [],
    };
  return reviewProjectIndexes(project, { ...options, diagnostics, programs });
}
