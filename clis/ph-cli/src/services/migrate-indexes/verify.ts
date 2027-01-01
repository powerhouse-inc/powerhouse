import {
  projectTypeErrors,
  type LegacyIndexSource,
  type SubgraphMigrationFile,
} from "@powerhousedao/codegen";
import {
  readProjectDefinitions,
  type ProjectModules,
} from "@powerhousedao/codegen/utils";
import type { SubgraphClass } from "@powerhousedao/reactor-api";
import {
  projectSubgraphGraphQL,
  readSubgraphProtocol,
  type IndexHandle,
} from "document-model";
import { importFailureRepair } from "document-model/tooling";
import type { DocumentNode } from "graphql";
import { isDeepStrictEqual } from "node:util";
import { definitionChecks } from "../model/check.js";
import { readIndexReviewOptions } from "../release/indexes.js";
import { errorText } from "../project-files.js";
import type { Review } from "./files.js";
import { compareOperations, compareSchema } from "./parity.js";
import { checkBinding } from "./proof.js";
import type { Candidate } from "./replay.js";
import { block, problem, type MigrationReport, type Parity } from "./report.js";

const entry = "./subgraphs/index.ts";
type Verified = { candidate: Candidate; signature: string };

async function checkCandidate(
  modules: ProjectModules,
  source: LegacyIndexSource,
  review: Review,
  report: MigrationReport,
  parity: Parity,
  installed: ReadonlyMap<string, IndexHandle>,
): Promise<Verified> {
  const namespace = await modules.importModule(source.source);
  const value = source.className && namespace[source.className];
  const read = readSubgraphProtocol(value);
  if (
    !source.className ||
    typeof value !== "function" ||
    value.name !== source.className ||
    read.kind !== "supported" ||
    read.protocol.version !== 2
  ) {
    throw new Error(
      "Export the original class name as a Subgraph with schema.indexQueries.",
    );
  }
  const barrel = await modules.importModule(entry);
  if (barrel[source.className] !== value) {
    throw new Error("Re-export " + source.className + " from " + entry + ".");
  }
  const description = read.protocol.describe();
  const definition = description.definition;
  if (
    !definition ||
    definition.schemaKind !== "typed" ||
    definition.formatVersion !== 2 ||
    !definition.indexBindings ||
    !definition.publicationSignature ||
    definition.name !== source.name
  ) {
    const messages = description.diagnostics
      .map((item) => item.message)
      .join(" ");
    throw new Error(
      messages ||
        "Keep the previous subgraphName and publish checked bindings for every field.",
    );
  }
  compareSchema(
    report,
    parity,
    source,
    review.fixtures!,
    projectSubgraphGraphQL(definition) as unknown as DocumentNode,
  );
  const bindings = read.protocol.indexBindings();
  const keys = [...bindings]
    .filter(([, binding]) => binding.definition.role !== "container")
    .map(([key]) => key)
    .sort();
  if (
    !isDeepStrictEqual(
      keys,
      source.fields.map((field) => field.coordinate).sort(),
    )
  ) {
    throw new Error(
      "Publish exactly the previously served query fields through schema.indexQueries.",
    );
  }
  for (const previous of source.fields) {
    const field = report.fields.find(
      (field) =>
        field.source === source.source &&
        field.coordinate === previous.coordinate,
    )!;
    const binding = bindings.get(field.coordinate);
    if (
      !isDeepStrictEqual(
        binding?.definition,
        definition.indexBindings[field.coordinate],
      )
    ) {
      block(
        report,
        field,
        ["mapping"],
        "The executable binding differs from its declaration.",
        "Bind the exact exported handle in the compiled publication.",
        true,
      );
      continue;
    }
    checkBinding(report, field, previous, source, review, binding, installed);
  }
  return {
    candidate: {
      name: definition.name,
      entry: value as SubgraphClass,
      bindings,
    },
    signature: definition.publicationSignature,
  };
}

function checkTypes(
  dir: string,
  changes: readonly SubgraphMigrationFile[],
  report: MigrationReport,
) {
  const typed = projectTypeErrors(
    dir,
    ["subgraphs", "document-models", "indexes"],
    changes
      .filter((change) => change.after !== null)
      .map((change) => change.path),
  );
  if (typed.kind === "untyped") return;
  if (typed.kind === "skipped") {
    problem(
      report,
      typed.reason.replaceAll(dir, "."),
      "Ensure tsconfig.json includes the staged source entries.",
    );
    return;
  }
  for (const issue of typed.errors) {
    problem(
      report,
      issue.lines.join(" ").replaceAll(dir, "."),
      "Fix the staged type error on line " + issue.line + " before applying.",
      "./" + issue.file,
    );
  }
}

export class MigrationLoadError extends Error {
  constructor(
    message: string,
    readonly repair: string,
  ) {
    super(message);
  }
}

function migrationLoadTimeout() {
  const value = process.env.PH_INDEX_MIGRATION_TIMEOUT_MS;
  if (value === undefined) return 300_000;
  if (!/^[1-9][0-9]*$/.test(value) || Number(value) > 2_147_483_647) {
    throw new MigrationLoadError(
      "Invalid PH_INDEX_MIGRATION_TIMEOUT_MS.",
      "Unset PH_INDEX_MIGRATION_TIMEOUT_MS or supply a whole number of milliseconds from 1 to 2147483647.",
    );
  }
  return Number(value);
}

export async function verifyCandidates(
  dir: string,
  root: string,
  against: unknown,
  sources: readonly LegacyIndexSource[],
  reviews: ReadonlyMap<string, Review>,
  changes: readonly SubgraphMigrationFile[],
  report: MigrationReport,
  parity: Parity,
) {
  const signatures: [string, string][] = [];
  const timeoutMs = migrationLoadTimeout();
  const abort = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new MigrationLoadError(
        `Timed out loading the staged definitions after ${timeoutMs} ms.`,
        "Check for slow or stalled imports. Retry on an idle machine or increase PH_INDEX_MIGRATION_TIMEOUT_MS before previewing again.",
      );
      reject(error);
      abort.abort(error);
    }, timeoutMs);
    timer.unref();
  });
  try {
    await Promise.race([
      timeout,
      readProjectDefinitions(
        dir,
        async (project, modules) => {
          abort.signal.throwIfAborted();
          const installed = new Map(
            (project.indexDeclarations?.plans ?? []).map((item) => [
              JSON.stringify(item.id),
              item.plan,
            ]),
          );
          const verified = new Map<LegacyIndexSource, Candidate>();
          parity.schema = "passed";
          for (const source of sources) {
            try {
              const checked = await checkCandidate(
                modules,
                source,
                reviews.get(source.source)!,
                report,
                parity,
                installed,
              );
              abort.signal.throwIfAborted();
              signatures.push([source.source, checked.signature]);
              verified.set(source, checked.candidate);
            } catch (error) {
              abort.signal.throwIfAborted();
              parity.schema = "failed";
              const reason = errorText(error).replaceAll(dir, ".");
              const repair = importFailureRepair(
                reason,
                "Compile the candidate at its final path and verify the subgraph exports and bindings.",
              );
              for (const field of report.fields.filter(
                (item) => item.source === source.source,
              )) {
                block(
                  report,
                  field,
                  ["schema", "mapping"],
                  reason,
                  repair,
                  true,
                );
              }
            }
          }
          const options = readIndexReviewOptions(root);
          const failed = options.diagnostics?.find(
            (item) => item.phase === "configuration",
          );
          if (failed) throw new Error(failed.message + " " + failed.repair);
          const seen = new Set<string>();
          const diagnostic = (
            item: NonNullable<typeof options.diagnostics>[number],
          ) => {
            if (item.severity !== "error") return;
            const key = JSON.stringify([
              item.code,
              item.source,
              item.path,
              item.message,
            ]);
            if (seen.has(key)) return;
            seen.add(key);
            problem(
              report,
              item.code + " " + item.message.replaceAll(dir, "."),
              item.repair,
              item.source?.specifier,
            );
          };
          let programs: Candidate["programs"];
          const definitions = await definitionChecks.edit(
            project,
            modules,
            {
              ...options,
              ...(against !== undefined && { against, release: true }),
            },
            (review) => {
              for (const item of review.diagnostics) diagnostic(item);
              programs = review.manifest?.selectors;
              if (review.manifest)
                report.comparison = {
                  candidateDigest: review.manifest.catalogDigest,
                  ...(review.baselineDigest && {
                    baselineDigest: review.baselineDigest,
                  }),
                  changes: review.changes,
                };
            },
          );
          abort.signal.throwIfAborted();
          for (const item of definitions.diagnostics) diagnostic(item);
          if (
            against !== undefined &&
            !report.comparison?.baselineDigest &&
            !report.diagnostics.length
          ) {
            problem(
              report,
              "No verified baseline for the staged package.",
              "Supply the last accepted manifest or registered absence with an independent PH_INDEX_RELEASE_HISTORY.",
            );
          }
          checkTypes(dir, changes, report);
          if (report.diagnostics.length || abort.signal.aborted) return;
          clearTimeout(timer);
          const { withReactor } = await import("./replay.js");
          parity.operations = "passed";
          for (const [source, candidate] of verified) {
            const fixtures = reviews.get(source.source)!.fixtures!;
            try {
              await withReactor(
                project,
                modules,
                { ...candidate, programs },
                async (replay) => {
                  await compareOperations(
                    report,
                    parity,
                    source,
                    fixtures,
                    replay,
                  );
                },
              );
            } catch (error) {
              parity.operations = "failed";
              throw new Error(
                "Could not execute staged replay for " +
                  source.source +
                  ". " +
                  errorText(error).replaceAll(dir, ".") +
                  " Check the fixture model versions, drive membership and installed publication.",
                { cause: error },
              );
            }
          }
        },
        { allowMissingConfig: true, signal: abort.signal },
      ),
    ]);
  } finally {
    clearTimeout(timer);
  }
  return signatures;
}
