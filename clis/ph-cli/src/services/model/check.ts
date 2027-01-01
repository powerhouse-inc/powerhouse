import type { DefinitionCheckReport } from "@powerhousedao/shared/document-model";
import {
  checkProjectDefinitions,
  documentModelChecks,
  type IndexReviewOptions,
  type IndexReview,
  type ProjectDefinitions,
  subgraphChecks,
} from "document-model/tooling";
import type { ReleaseDecision } from "../release/approval.js";
import type { ReleaseCheck } from "../release/evidence.js";
import type { ProjectModules } from "@powerhousedao/codegen/utils";
import { readProjectSubgraphs } from "./subgraphs.js";
import {
  type ModelRunOptions,
  processStreams,
  runModelCommand,
} from "./run.js";
import { renderCheckReport } from "./render.js";
import { prepareIndexReview } from "./indexes.js";
import { readIndexReviewOptions } from "../release/indexes.js";

async function subgraphContributions(
  project: ProjectDefinitions,
  modules: ProjectModules,
) {
  const subgraphs = await readProjectSubgraphs(project, modules);
  if (subgraphs === undefined) return undefined;
  return {
    checks: subgraphChecks,
    input: { subgraphs: subgraphs.input },
    inventory: subgraphs.inventory,
  };
}

/**
 * The edit and the release profile of the definition check, as `ph model
 * check` runs them and the definitions worker runs them for `ph build`.
 */
export const definitionChecks = {
  edit: async (
    project: ProjectDefinitions,
    modules: ProjectModules,
    options: IndexReviewOptions = readIndexReviewOptions(project.packageRoot),
    onIndexes?: (indexes: IndexReview) => void,
  ): Promise<DefinitionCheckReport> => {
    const contributions = await subgraphContributions(project, modules);
    const indexes = await prepareIndexReview(project, {
      ...options,
      subgraphs: contributions?.input.subgraphs.described,
    });
    const checked = { ...project, indexReview: indexes };
    const report =
      contributions === undefined
        ? await checkProjectDefinitions(checked)
        : await checkProjectDefinitions(
            { ...checked, ...contributions.input },
            {
              checks: [...documentModelChecks, ...contributions.checks],
              definitions: contributions.inventory,
            },
          );
    onIndexes?.(indexes);
    return report;
  },
  release: async (
    project: ProjectDefinitions,
    modules: ProjectModules,
    options: IndexReviewOptions = readIndexReviewOptions(project.packageRoot),
  ): Promise<ReleaseCheck> => {
    const contributions = await subgraphContributions(project, modules);
    const indexReview = await prepareIndexReview(project, {
      ...options,
      release: true,
      subgraphs: contributions?.input.subgraphs.described,
    });
    const { checkForRelease } = await import("../release/evidence.js");
    return await checkForRelease(
      { ...project, indexReview },
      modules,
      contributions === undefined ? {} : { contributions },
    );
  },
};

/** `ph model check`. Returns the exit code. */
export async function runModelCheck(
  args: {
    readonly json: boolean;
    readonly release?: boolean;
    readonly prepack?: boolean;
    readonly against?: string;
    readonly indexProfile?: string;
  },
  options: ModelRunOptions = {},
): Promise<number> {
  if (args.prepack) {
    if (args.against !== undefined || args.indexProfile !== undefined) {
      (options.streams ?? processStreams).err(
        "ph model check --prepack cannot take --against or --index-profile.\n",
      );
      return 2;
    }
    if (args.release) {
      (options.streams ?? processStreams).err(
        "ph model check could not run: --prepack and --release cannot be combined.\n",
      );
      return 2;
    }
    return await runPrepackCheck(args.json, options);
  }
  const comparison = readIndexReviewOptions(
    options.projectRoot ?? process.cwd(),
    args,
  );
  return await runModelCommand(
    {
      name: "ph model check",
      json: args.json,
      read: async (project, modules) =>
        args.release
          ? (await definitionChecks.release(project, modules, comparison))
              .report
          : await definitionChecks.edit(project, modules, comparison),
      render: renderCheckReport,
    },
    options,
  );
}

/**
 * `ph model check --prepack`: 0 when the release approval matches the
 * package, 1 when it does not, 2 when it cannot be checked. Loads none of
 * the package's modules.
 */
async function runPrepackCheck(
  json: boolean,
  options: ModelRunOptions,
): Promise<number> {
  const streams = options.streams ?? processStreams;
  const { renderReleaseDecision, verifyRelease } =
    await import("../release/verify.js");
  let decision: ReleaseDecision;
  try {
    decision = verifyRelease(options.projectRoot ?? process.cwd());
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    streams.err(`ph model check --prepack could not run: ${message}\n`);
    return 2;
  }
  streams.out(
    `${json ? JSON.stringify({ decision: decision.decision, reasons: decision.reasons }) : renderReleaseDecision(decision)}\n`,
  );
  return decision.decision === "approved" ? 0 : 1;
}
