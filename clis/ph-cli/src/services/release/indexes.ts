import { pathWithin } from "@powerhousedao/shared/clis/real-paths";
import type { DefinitionDiagnostic } from "@powerhousedao/shared/document-model";
import type { IndexReviewOptions } from "document-model/tooling";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { z } from "zod";
import { readReleaseApproval } from "./files.js";

export const INDEX_MANIFEST_FILE = "index-manifest.json";

export type IndexArguments = {
  readonly against?: string;
  readonly indexProfile?: string;
  readonly outDir?: string;
};

const metadata = z.object({
  name: z.string().min(1),
  version: z.string().min(1).optional(),
});

function identity(
  projectRoot: string,
): Pick<IndexReviewOptions, "packageName" | "packageVersion"> {
  try {
    const { name, version } = metadata.parse(
      JSON.parse(readFileSync(join(projectRoot, "package.json"), "utf8")),
    );
    return { packageName: name, ...(version && { packageVersion: version }) };
  } catch {
    return {};
  }
}

export function indexAuthorityData(projectRoot: string, file: string): unknown {
  const root = realpathSync.native(projectRoot);
  const path = realpathSync.native(resolve(projectRoot, file));
  if (pathWithin(root, path) !== null || statSync(path).nlink !== 1)
    throw new TypeError(
      "The operator's release history must be an independent file outside the candidate package.",
    );
  const text = readFileSync(path, "utf8");
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function indexReleaseLine() {
  return process.env.PH_INDEX_RELEASE_LINE?.trim() || "default";
}

export function readIndexReviewOptions(
  projectRoot: string,
  args: IndexArguments = {},
): IndexReviewOptions {
  const diagnostics: DefinitionDiagnostic[] = [];
  const packageIdentity = identity(projectRoot);
  const read = (
    file: string,
    label: "against" | "indexProfile" | "acceptedHistory",
  ): unknown => {
    try {
      if (label === "acceptedHistory")
        return indexAuthorityData(projectRoot, file);
      const text = readFileSync(resolve(projectRoot, file), "utf8");
      try {
        return JSON.parse(text);
      } catch {
        return null;
      }
    } catch (error) {
      const untrusted = error instanceof TypeError;
      diagnostics.push({
        code: untrusted
          ? "PH-DM-INDEX-COMPATIBILITY"
          : "PH-CONFIG-SOURCE-INVALID",
        severity: "error",
        phase: untrusted ? "definition" : "configuration",
        source: { specifier: "./package.json" },
        path: [label],
        message: untrusted ? error.message : `Cannot read the ${label} file.`,
        repair:
          label === "acceptedHistory"
            ? "Select a readable, independently controlled PH_INDEX_RELEASE_HISTORY file outside the candidate package."
            : `Supply a readable JSON file with ${label === "against" ? "--against" : "--index-profile"}.`,
      });
    }
  };
  const historyPath = process.env.PH_INDEX_RELEASE_HISTORY;
  const acceptedHistory =
    historyPath === undefined
      ? undefined
      : read(historyPath, "acceptedHistory");
  const against =
    args.against === undefined ? undefined : read(args.against, "against");
  const deployment =
    args.indexProfile === undefined
      ? undefined
      : read(args.indexProfile, "indexProfile");
  const approval = readReleaseApproval(projectRoot);
  const predecessorRecorded =
    (approval.kind === "found" &&
      approval.approval.report.definitions.some(
        (entry) =>
          entry.kind === "package" && entry.key === packageIdentity.packageName,
      )) ||
    existsSync(
      resolve(projectRoot, args.outDir ?? "dist", INDEX_MANIFEST_FILE),
    );
  return {
    ...packageIdentity,
    releaseLine: indexReleaseLine(),
    acceptedHistory,
    against,
    deployment,
    predecessorRecorded,
    diagnostics,
  };
}
