import type {
  DefinitionSource,
  Sha256Digest,
} from "@powerhousedao/shared/document-model";
import { canonicalDigest } from "@powerhousedao/shared/definition/kernel";
import { ROOT_TYPES } from "@powerhousedao/shared/definition/internal";
import type { DefinitionInspectionReport } from "../inspect/types.js";
import { definitionStatus, sortedUniqueDiagnostics } from "../report/status.js";
import type { LoadedDefinitionProject } from "../report/types.js";
import type { SubgraphCheckInput } from "./input.js";
import { reviewProjectIndexes } from "../indexes/review.js";

/** @experimental One subgraph, as `ph model inspect` prints it. */
export type SubgraphInspection =
  | {
      readonly style: "current";
      readonly name: string;
      readonly source: DefinitionSource;
      readonly digest: Sha256Digest;
      readonly hasSubscriptions: boolean;
      /** Schema coordinates of the entries, in entry order: `Query.x`, `Type.field`, or the abstract type a resolveType serves. */
      readonly entries: readonly string[];
      readonly types: readonly string[];
      readonly scalars: readonly {
        readonly name: string;
        readonly implementation: string;
      }[];
    }
  | {
      readonly style: "legacy";
      readonly name: string | null;
      readonly source: DefinitionSource;
    };

/** @experimental An inspection report with the project's subgraphs. */
export type SubgraphInspectionReport = DefinitionInspectionReport & {
  readonly subgraphs: readonly SubgraphInspection[];
};

function coordinates(
  entries: SubgraphCheckInput["described"][number]["definition"]["entries"],
): readonly string[] {
  return entries.map((entry) => {
    switch (entry.kind) {
      case "query":
      case "mutation":
      case "subscription":
        return `${ROOT_TYPES[entry.kind]}.${entry.fieldName}`;
      case "computed-field":
        return `${entry.typeName}.${entry.fieldName}`;
      case "resolve-type":
      case "is-type-of":
        return entry.typeName;
    }
  });
}

/**
 * @experimental Adds the project's subgraphs to an inspection report: a
 * `subgraphs` section, the subgraph diagnostics, and a status that counts
 * them. A project whose only definitions are subgraphs is not skipped.
 */
export function withSubgraphInspection(
  project: LoadedDefinitionProject,
  report: DefinitionInspectionReport,
  subgraphs: SubgraphCheckInput,
): SubgraphInspectionReport {
  const review =
    project.indexReview ??
    reviewProjectIndexes(project, { subgraphs: subgraphs.described });
  const diagnostics = sortedUniqueDiagnostics([
    ...report.diagnostics,
    ...review.diagnostics,
    ...subgraphs.diagnostics,
  ]);
  return {
    ...report,
    ...(review.manifest && {
      catalogDigest: review.manifest.catalogDigest,
      publications: review.manifest.publications,
      changes: review.changes,
    }),
    status: definitionStatus({
      ...(project.skipReason !== undefined && {
        skipReason: project.skipReason,
      }),
      definitions: [
        ...project.artifacts,
        ...subgraphs.described,
        ...(review.manifest ? [review.manifest] : []),
      ],
      diagnostics,
    }),
    diagnostics,
    subgraphs: [
      ...subgraphs.described.map(
        ({ name, source, definition }): SubgraphInspection => ({
          style: "current",
          name,
          source,
          digest: canonicalDigest(definition),
          hasSubscriptions: definition.hasSubscriptions,
          entries: coordinates(definition.entries),
          types: definition.types.map((type) => type.name),
          scalars: definition.scalars.map(({ name, implementation }) => ({
            name,
            implementation,
          })),
        }),
      ),
      ...subgraphs.schemaFirst.map(({ name, source }): SubgraphInspection => ({
        style: "legacy",
        name,
        source,
      })),
    ],
  };
}
