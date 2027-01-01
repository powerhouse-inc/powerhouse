import { pathWithin } from "@powerhousedao/shared/clis/real-paths";
import {
  compareIndexRelease,
  indexManifestDigest,
  parseIndexManifest,
  parseIndexReleaseHistory,
  type IndexManifest,
  type IndexReview,
} from "document-model/tooling";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";
import type { ApprovedIndexes } from "./approval.js";
import {
  INDEX_MANIFEST_FILE,
  indexAuthorityData,
  indexReleaseLine,
} from "./indexes.js";

const packageIdentity = z.object({
  name: z.string(),
  version: z.string().optional(),
});

const baselineData = z.looseObject({
  kind: z.enum(["powerhouse.index-baseline", "powerhouse.index-manifest"]),
  formatVersion: z.literal(1),
  packageName: z.string().min(1),
  releaseLine: z.string().min(1),
});

function installedVersion(root: string, name: string) {
  if (
    !/^(?:@[^/\\]+\/)?[^/\\]+$/u.test(name) ||
    name.split("/").some((n) => n === "." || n === "..")
  )
    return;
  for (let dir = root; ; dir = dirname(dir)) {
    const path = join(dir, "node_modules", name, "package.json");
    if (existsSync(path))
      return packageIdentity.parse(JSON.parse(readFileSync(path, "utf8")))
        .version;
    if (dir === dirname(dir)) return;
  }
}

function checkSources(root: string, manifest: IndexManifest) {
  const actual = packageIdentity.parse(
    JSON.parse(readFileSync(join(root, "package.json"), "utf8")),
  );
  if (
    actual.name !== manifest.packageName ||
    actual.version !== manifest.packageVersion
  )
    throw new Error(
      "The index manifest belongs to a different package version.",
    );
  const directory = realpathSync.native(root);
  for (const { specifier, digest } of manifest.sourceEvidence.files) {
    const path = realpathSync.native(resolve(directory, specifier));
    if (pathWithin(directory, path) === null)
      throw new Error("An index source leaves the package.");
    const bytes = readFileSync(path, "utf8");
    const hash = createHash("sha256")
      .update(JSON.stringify(bytes))
      .digest("hex");
    if (digest !== `sha256:${hash}`)
      throw new Error(`The checked index source ${specifier} changed.`);
  }
  for (const { name, version } of manifest.sourceEvidence.packages) {
    if (installedVersion(root, name) !== version)
      throw new Error(
        `The checked dependency ${name}@${version} is missing or changed.`,
      );
  }
}

function checkBaseline(
  projectRoot: string,
  manifest: IndexManifest,
  approval: ApprovedIndexes,
) {
  if (manifest.releaseLine !== indexReleaseLine())
    throw new Error(
      "The approved index catalog belongs to another release line.",
    );
  if (
    indexManifestDigest(manifest) !== approval.manifestDigest ||
    manifest.catalogDigest !== approval.catalogDigest
  )
    throw new Error(
      "The packed index manifest differs from the approved catalog or selector artifacts.",
    );
  const path = process.env.PH_INDEX_RELEASE_HISTORY;
  if (!path)
    throw new Error(
      "No operator-controlled release history verifies the index comparison.",
    );
  const history = parseIndexReleaseHistory(
    indexAuthorityData(projectRoot, path),
  );
  const authority = history.packages.find(
    (p) =>
      p.packageName === manifest.packageName &&
      p.releaseLine === manifest.releaseLine,
  );
  const comparison = compareIndexRelease(manifest, {
    against: approval.baseline,
    authority,
    release: true,
  });
  if (
    comparison.baselineDigest !== approval.baselineDigest ||
    comparison.diagnostics.some((d) => d.severity === "error")
  )
    throw new Error(
      "The index baseline no longer agrees with accepted history or the required migration evidence.",
    );
  checkSources(projectRoot, manifest);
}

export function approveIndexManifest(
  root: string,
  review: IndexReview | undefined,
  against: string | undefined,
  packed: Buffer | undefined,
): ApprovedIndexes | undefined {
  if (!review?.manifest) {
    if (packed)
      throw new Error("The package includes an unchecked index-manifest.json.");
    return;
  }
  if (!packed) throw new Error("The packed package omits index-manifest.json.");
  if (!review.baselineDigest || !against)
    throw new Error("The managed catalog has no verified comparison baseline.");
  const manifest = parseIndexManifest(JSON.parse(packed.toString("utf8")));
  const baseline = baselineData.parse(
    JSON.parse(readFileSync(resolve(root, against), "utf8")),
  );
  const evidence = {
    manifestDigest: indexManifestDigest(review.manifest),
    catalogDigest: review.manifest.catalogDigest,
    baselineDigest: review.baselineDigest,
    baseline,
  };
  checkBaseline(root, manifest, evidence);
  return evidence;
}

export function verifyApprovedIndexes(
  root: string,
  output: string,
  evidence: ApprovedIndexes,
): string | undefined {
  try {
    const data: unknown = JSON.parse(
      readFileSync(resolve(root, output, INDEX_MANIFEST_FILE), "utf8"),
    );
    checkBaseline(root, parseIndexManifest(data), evidence);
  } catch (error) {
    return error instanceof Error && !(error instanceof z.ZodError)
      ? error.message.replaceAll(root, ".")
      : "The approved index catalog or release history is malformed.";
  }
}
