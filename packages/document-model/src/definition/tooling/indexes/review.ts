import type { IndexSelectorProgram } from "@powerhousedao/shared/definition/internal";
import type { DefinitionDiagnostic } from "@powerhousedao/shared/document-model";
import type { LoadedDefinitionProject } from "../report/types.js";
import { createIndexManifest } from "./catalog.js";
import type { IndexDeclarations } from "./contract.js";
import {
  compareIndexRelease,
  compatibilityDiagnostic,
  parseIndexReleaseHistory,
} from "./history.js";
import { checkIndexProfile, deploymentRequirements } from "./profile.js";
import type { IndexHistoryEntry, IndexReview, IndexSubgraph } from "./types.js";

export type IndexReviewOptions = {
  readonly packageName?: string;
  readonly packageVersion?: string;
  readonly releaseLine?: string;
  readonly release?: boolean;
  readonly against?: unknown;
  readonly acceptedHistory?: unknown;
  readonly predecessorRecorded?: boolean;
  readonly deployment?: unknown;
  readonly subgraphs?: readonly IndexSubgraph[];
  readonly programs?: readonly IndexSelectorProgram[];
  readonly diagnostics?: readonly DefinitionDiagnostic[];
};

export function reviewProjectIndexes(
  project: Pick<LoadedDefinitionProject, "artifacts" | "indexDeclarations"> &
    Partial<Pick<LoadedDefinitionProject, "diagnostics">>,
  options: IndexReviewOptions = {},
): IndexReview {
  const profile = options.release ? "release" : "edit";
  const diagnostics = [...(options.diagnostics ?? [])];
  const packageName =
    project.indexDeclarations?.packageName ?? options.packageName ?? "";
  const releaseLine = options.releaseLine ?? "default";
  let authority: IndexHistoryEntry | undefined;
  if (options.acceptedHistory !== undefined) {
    try {
      const history = parseIndexReleaseHistory(options.acceptedHistory);
      authority = history.packages.find(
        (h) => h.packageName === packageName && h.releaseLine === releaseLine,
      );
    } catch {
      diagnostics.push(
        compatibilityDiagnostic(
          packageName,
          "The configured authority history is malformed, ambiguous or internally inconsistent.",
          ["acceptedHistory"],
        ),
      );
    }
  }
  const managed =
    project.indexDeclarations !== undefined ||
    options.predecessorRecorded ||
    authority?.accepted.length ||
    options.subgraphs?.some((s) => s.definition.formatVersion === 2);
  if (
    !managed &&
    options.against === undefined &&
    options.deployment === undefined
  )
    return { profile, diagnostics, changes: [] };
  // An error during discovery can prevent the package entry from loading.
  // Comparing a partial catalog would report live indexes as removed.
  const loadErrors = project.diagnostics?.filter((d) => d.severity === "error");
  if (loadErrors?.length)
    return {
      profile,
      diagnostics: [...diagnostics, ...loadErrors],
      changes: [],
    };
  const declarations: IndexDeclarations = project.indexDeclarations ?? {
    packageName,
    ...(options.packageVersion && { packageVersion: options.packageVersion }),
    plans: [],
    restrictions: [],
    exportsRestrictions: false,
    sourceEvidence: { formatVersion: 1, files: [], packages: [] },
  };
  const result = createIndexManifest(declarations, project.artifacts, {
    releaseLine,
    subgraphs: options.subgraphs,
    programs: options.programs,
  });
  diagnostics.push(...result.diagnostics);
  if (result.diagnostics.some((d) => d.severity === "error"))
    return { profile, diagnostics, changes: [] };
  const { manifest } = result;
  const missingInput = diagnostics.some(
    (d) =>
      d.severity === "error" &&
      (d.path[0] === "against" || d.path[0] === "acceptedHistory"),
  );
  const comparison = compareIndexRelease(manifest, {
    authority,
    against: missingInput ? undefined : options.against,
    release: !missingInput && !!managed && options.release,
  });
  diagnostics.push(...comparison.diagnostics);
  const requirements = deploymentRequirements(manifest);
  if (options.deployment !== undefined)
    diagnostics.push(
      ...checkIndexProfile(manifest, requirements, options.deployment),
    );
  return {
    profile,
    ...(managed && { manifest, requirements }),
    diagnostics,
    changes: comparison.changes,
    ...(comparison.baselineDigest && {
      baselineDigest: comparison.baselineDigest,
    }),
  };
}
