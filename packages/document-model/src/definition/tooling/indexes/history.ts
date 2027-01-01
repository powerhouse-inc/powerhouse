import {
  checkIndexSelectorRevision,
  ModelIndexError,
  type IndexSelectorRevision,
} from "@powerhousedao/shared/definition/internal";
import {
  canonicalDigest,
  canonicalJson,
} from "@powerhousedao/shared/definition/kernel";
import type { DefinitionDiagnostic } from "@powerhousedao/shared/document-model";
import { toolingDiagnostics } from "../diagnostic-codes.js";
import { indexLocation, indexManifestDigest } from "./catalog.js";
import { compareIndexManifests } from "./comparison.js";
import { PACKAGE_SOURCE } from "./contract.js";
import { parseIndexManifest } from "./manifest.js";
import { absenceSchema, historySchema } from "./schemas.js";
import type {
  IndexAbsence,
  IndexComparison,
  IndexHistoryEntry,
  IndexManifest,
  IndexReleaseHistory,
} from "./types.js";

export function parseIndexReleaseHistory(value: unknown): IndexReleaseHistory {
  const data: unknown = JSON.parse(canonicalJson(value));
  const history = historySchema.parse(data);
  const identities = new Set<string>();
  const packages = history.packages.map((entry) => {
    const key = canonicalJson([entry.packageName, entry.releaseLine]);
    if (identities.has(key))
      throw new TypeError("Ambiguous package release history.");
    identities.add(key);
    const accepted = entry.accepted.map(parseIndexManifest);
    const revisions: IndexSelectorRevision[] = [];
    for (const manifest of accepted) {
      if (
        manifest.packageName !== entry.packageName ||
        manifest.releaseLine !== entry.releaseLine
      )
        throw new TypeError(
          "An accepted manifest belongs to a different release line.",
        );
      for (const selector of manifest.selectors) {
        checkIndexSelectorRevision(selector, revisions);
        revisions.push(selector);
      }
    }
    return { ...entry, accepted };
  });
  return { ...history, packages };
}

export function indexRevisionHistory(history?: IndexHistoryEntry) {
  return (
    history?.accepted.flatMap((m) =>
      m.selectors.map(
        ({
          id,
          revision,
          programDigest,
          targetDigest,
          toolchainDigest,
          artifactDigest,
        }) => ({
          id,
          revision,
          programDigest,
          targetDigest,
          toolchainDigest,
          artifactDigest,
        }),
      ),
    ) ?? []
  );
}

function verifyBaseline(
  value: unknown,
  authority: IndexHistoryEntry,
): IndexManifest | IndexAbsence {
  const last = authority.accepted.at(-1);
  if (last) {
    const supplied = parseIndexManifest(value);
    if (indexManifestDigest(last) !== indexManifestDigest(supplied))
      throw new TypeError(
        "The baseline is not the latest accepted packed manifest for this package and release line.",
      );
    return supplied;
  }
  const absent = absenceSchema.safeParse(value);
  if (
    !absent.success ||
    !authority.registration ||
    absent.data.packageName !== authority.packageName ||
    absent.data.releaseLine !== authority.releaseLine ||
    absent.data.evidenceRef !== authority.registration.evidenceRef
  )
    throw new TypeError(
      "Absence needs the authority's initial registration or an inventory of the pre-index release's public operations.",
    );
  return absent.data;
}

export function compatibilityDiagnostic(
  packageName: string,
  message: string,
  path: readonly (string | number)[] = ["against"],
) {
  return toolingDiagnostics.create({
    code: "PH-DM-INDEX-COMPATIBILITY",
    source: PACKAGE_SOURCE,
    definition: { kind: "package", key: packageName },
    path,
    message,
    repair:
      path[0] === "acceptedHistory"
        ? "Set PH_INDEX_RELEASE_HISTORY to the independent release history file for this package and release line, outside the candidate project."
        : "Supply --against with the latest accepted packed manifest or a registered absence record for this package and release line.",
  });
}

export function compareIndexRelease(
  candidate: IndexManifest,
  options: {
    readonly against?: unknown;
    readonly authority?: IndexHistoryEntry;
    readonly release?: boolean;
  },
): IndexComparison {
  const diagnostics: DefinitionDiagnostic[] = [];
  const { packageName, releaseLine } = candidate;
  const { authority, release, against } = options;
  const revisions = indexRevisionHistory(authority);
  let baseline: IndexManifest | IndexAbsence | undefined;
  if (against !== undefined) {
    const registered =
      authority?.packageName === packageName &&
      authority.releaseLine === releaseLine;
    try {
      if (!registered)
        throw new TypeError(
          "No independent release history verifies this package and release line.",
        );
      baseline = verifyBaseline(against, authority);
    } catch (error) {
      diagnostics.push(
        compatibilityDiagnostic(
          packageName,
          error instanceof TypeError
            ? error.message
            : "The supplied data is not an approved index baseline.",
          registered ? ["against"] : ["acceptedHistory"],
        ),
      );
    }
  } else if (release) {
    diagnostics.push(
      compatibilityDiagnostic(
        packageName,
        `A managed release of ${packageName} requires a verified comparison baseline.`,
      ),
    );
  }
  const changes = compareIndexManifests(baseline, candidate);
  for (const program of candidate.selectors) {
    try {
      checkIndexSelectorRevision(program, revisions);
    } catch (error) {
      if (!(error instanceof ModelIndexError)) throw error;
      const entry = candidate.plans.find(
        (p) => canonicalJson(p.id) === canonicalJson(program.id.slice(0, 3)),
      );
      diagnostics.push(
        toolingDiagnostics.create({
          code: "PH-DM-INDEX-REVISION",
          ...(entry
            ? indexLocation(entry, ["selector", "revision"])
            : { source: PACKAGE_SOURCE, path: ["selectors"] }),
          message: `${canonicalJson(program.id)} revision ${program.revision}: ${error.message}`,
          repair:
            "Use a new revision for changed code. For rollback, select the exact previously approved artifact.",
        }),
      );
    }
  }
  if (baseline?.kind === "powerhouse.index-manifest") {
    const migration = authority?.migrations?.some(
      (m) =>
        m.from === baseline.catalogDigest && m.to === candidate.catalogDigest,
    );
    for (const change of changes) {
      const entry = candidate.plans.find(
        (p) => canonicalJson(p.id) === canonicalJson(change.id),
      );
      const previous = baseline.plans.find(
        (p) => canonicalJson(p.id) === canonicalJson(change.id),
      );
      const subject = entry ?? previous;
      if (!subject) continue;
      if (
        !change.publication &&
        entry?.latestAliases?.length &&
        previous &&
        canonicalJson(entry.coverage.map((c) => c.coveredVersions)) !==
          canonicalJson(previous.coverage.map((c) => c.coveredVersions))
      ) {
        diagnostics.push(
          toolingDiagnostics.create({
            code: "PH-DM-INDEX-COVERAGE",
            ...indexLocation(entry, ["sources"]),
            message: `The latest alias ${entry.latestAliases.join(", ")} now binds ${canonicalJson(entry.coverage)}.`,
            repair:
              "Review the new source version, or import an explicitly versioned model to keep the old coverage pinned.",
          }),
        );
      }
      if (
        release &&
        !migration &&
        (change.change === "breaking" || change.change === "removed")
      ) {
        const name = change.publication?.join(".") ?? canonicalJson(change.id);
        diagnostics.push(
          toolingDiagnostics.create({
            code: "PH-DM-INDEX-COMPATIBILITY",
            ...indexLocation(subject),
            message: `${name} is ${change.change === "removed" ? "removed" : "incompatible with the accepted release"}. Required actions: ${change.actions.join(", ")}.`,
            repair:
              "Retain the old logical contract alongside a versioned replacement, or register a consumer migration for this exact catalog transition.",
          }),
        );
      }
    }
  }
  return {
    changes,
    revisions,
    diagnostics,
    ...(baseline && { baseline, baselineDigest: canonicalDigest(baseline) }),
  };
}
