import type { DefinitionCheckReport } from "@powerhousedao/shared/document-model";
import type { IndexManifest } from "document-model/tooling";
import {
  readIndexReviewOptions,
  type IndexArguments,
} from "../release/indexes.js";
import type { ReleaseCheck } from "../release/evidence.js";
import { definitionChecks } from "./check.js";
import { readProjectDefinitions } from "@powerhousedao/codegen/utils";
import { z } from "zod";

/**
 * What the definitions worker reports for each profile. `ph build` forks the
 * worker so the package's own modules never run in the build process.
 */
export type DefinitionsResults = {
  readonly barrels: readonly string[];
  readonly browser: readonly string[];
  readonly node: readonly string[];
  readonly edit: DefinitionCheckReport;
  readonly release: ReleaseCheck;
};

export type DefinitionsProfile = keyof DefinitionsResults;
export type DefinitionsArguments = IndexArguments & {
  readonly stage?: string;
  readonly expectedDigest?: string;
};

/** The worker's one IPC message: the check's result, or why it could not run. */
export type DefinitionsReply<P extends DefinitionsProfile> =
  | {
      readonly ok: true;
      readonly result: DefinitionsResults[P];
      readonly indexManifest?: IndexManifest;
    }
  | { readonly ok: false; readonly message: string };

async function check(
  projectRoot: string,
  profile: DefinitionsProfile,
  args: DefinitionsArguments,
): Promise<DefinitionsReply<DefinitionsProfile>> {
  try {
    if (profile === "barrels") {
      const { regenerateDocumentModelBarrels } =
        await import("@powerhousedao/codegen");
      return {
        ok: true,
        result: await regenerateDocumentModelBarrels(projectRoot),
      };
    }
    if (profile === "node" || profile === "browser") {
      if (!args.stage || !args.expectedDigest)
        throw new Error("Missing staged manifest path or digest.");
      const { verifyIndexTarget } = await import("./index-target.js");
      return {
        ok: true,
        result: await verifyIndexTarget(
          args.stage,
          profile,
          args.expectedDigest,
        ),
      };
    }
    const options = readIndexReviewOptions(projectRoot, args);
    return await readProjectDefinitions(
      projectRoot,
      async (project, modules) => {
        if (profile === "release") {
          const result = await definitionChecks.release(
            project,
            modules,
            options,
          );
          return { ok: true, result, indexManifest: result.indexes?.manifest };
        }
        let indexManifest: IndexManifest | undefined;
        const result = await definitionChecks.edit(
          project,
          modules,
          options,
          (indexes) => {
            indexManifest = indexes.manifest;
          },
        );
        return { ok: true, result, indexManifest };
      },
      { allowMissingConfig: true },
    );
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

// The build that forked this worker has gone: nothing is left to report to.
process.on("disconnect", () => process.exit(1));
const [projectRoot, profile, args] = process.argv.slice(2) as [
  string,
  DefinitionsProfile,
  string,
];
const parameters = z.object({
  against: z.string().optional(),
  indexProfile: z.string().optional(),
  outDir: z.string().optional(),
  stage: z.string().optional(),
  expectedDigest: z.string().optional(),
});
const reply = await check(
  projectRoot,
  profile,
  parameters.parse(JSON.parse(args)),
);
// Exit once the reply is sent: a module's timer must not keep the worker alive.
process.send!(reply, () => process.exit(0));
