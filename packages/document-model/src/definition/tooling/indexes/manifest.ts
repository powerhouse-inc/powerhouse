import {
  bindPackageIndexPrograms,
  indexId,
  validateIndexAccess,
  validateIndexRestrictions,
  validateIndexSelectorProgram,
  validateModelIndex,
  validatePackageIndex,
  type IndexDependency,
} from "@powerhousedao/shared/definition/internal";
import {
  canonicalJson,
  compareCodeUnits,
} from "@powerhousedao/shared/definition/kernel";
import { catalogDigest } from "./catalog.js";
import { compareIds } from "./contract.js";
import { describeOperators, indexSignature } from "./description.js";
import {
  bindingTarget,
  comparePublications,
  matchesBinding,
  publicationFor,
} from "./publications.js";
import { manifestSchema } from "./schemas.js";
import type { IndexManifest, IndexManifestPlan } from "./types.js";

function requireMatching(
  condition: boolean,
  message: string,
): asserts condition {
  if (!condition) throw new TypeError(`Invalid index manifest. ${message}`);
}

function same(a: unknown, b: unknown) {
  return canonicalJson(a) === canonicalJson(b);
}

function checkPlan(manifest: IndexManifest, entry: IndexManifestPlan) {
  const { plan, id, signature } = entry;
  if (plan.source === "model") {
    validateModelIndex(plan);
    if (plan.selector) {
      const selector = plan.selector;
      const program = manifest.selectors.find((p) => same(p.id, selector.id));
      requireMatching(
        program !== undefined &&
          program.programDigest === selector.programDigest &&
          program.revision === selector.revision,
        "A selector program or revision does not match its plan.",
      );
    }
  } else {
    validatePackageIndex(plan);
    requireMatching(
      plan.packageName === manifest.packageName,
      "Incorrect package plan owner.",
    );
    const bound = bindPackageIndexPrograms(plan, manifest.selectors);
    requireMatching(
      bound.planDigest === plan.planDigest,
      "Unresolved selector dependency.",
    );
  }
  validateIndexAccess(plan, manifest.restrictions);
  requireMatching(
    same(indexId(plan), id) && same(signature, indexSignature(plan)),
    "Incorrect logical ID or result signature.",
  );
  const expected = describeOperators(plan);
  requireMatching(
    same(entry.requiredCapabilities, expected.requiredCapabilities) &&
      same(entry.operators, expected.operators),
    "The evaluator and operator requirements disagree with the plan.",
  );
  checkIndexInventory(entry, plan.dependencies, manifest.packageName);
}

export function checkIndexInventory(
  {
    id,
    handle,
    coverage,
  }: Pick<IndexManifestPlan, "id" | "handle" | "coverage">,
  dependencies: readonly IndexDependency[],
  packageName: string,
) {
  const { exportPath, specifier } = handle;
  requireMatching(
    packageName.length > 0 &&
      specifier === `${packageName}/document-models` &&
      same(exportPath.slice(-2), ["indexes", id.at(-1)]) &&
      (id.length === 2
        ? exportPath.length === 2 && id[0] === packageName
        : exportPath.length === 3 && exportPath[0].endsWith(`V${id[1]}`)),
    "The stable handle path does not identify this plan.",
  );
  const covered = new Set(
    dependencies
      .filter((d) => d.kind !== "drive-folder")
      .map((d) => canonicalJson([d.documentType, d.version])),
  );
  for (const [i, source] of coverage.entries()) {
    requireMatching(
      (!i ||
        compareCodeUnits(coverage[i - 1].documentType, source.documentType) <
          0) &&
        source.coveredVersions.length > 0 &&
        [source.coveredVersions, source.uncoveredVersions ?? []].every(
          (versions) => versions.every((v, j) => !j || v > versions[j - 1]),
        ),
      "Empty, unordered or duplicate coverage inventory.",
    );
    for (const version of source.coveredVersions) {
      requireMatching(
        covered.delete(canonicalJson([source.documentType, version])),
        "Incorrect version coverage.",
      );
    }
    requireMatching(
      !source.uncoveredVersions?.some((v) =>
        source.coveredVersions.includes(v),
      ),
      "Contradictory version coverage.",
    );
  }
  requireMatching(covered.size === 0, "Incomplete version coverage.");
}

function checkManifest(value: unknown): asserts value is IndexManifest {
  if (!manifestSchema.safeParse(value).success)
    throw new TypeError(
      "Incompatible or incomplete powerhouse.index-manifest format 1.",
    );
}

export function parseIndexManifest(input: unknown): IndexManifest {
  const data: unknown = JSON.parse(canonicalJson(input));
  checkManifest(data);
  validateIndexRestrictions(data.restrictions);
  requireMatching(
    data.exportsRestrictions || !data.restrictions.length,
    "Missing restrictions export.",
  );
  const { files, packages } = data.sourceEvidence;
  requireMatching(
    files.every(
      ({ specifier }, i) =>
        !i || compareCodeUnits(files[i - 1].specifier, specifier) < 0,
    ) &&
      packages.every(
        ({ name }, i) => !i || compareCodeUnits(packages[i - 1].name, name) < 0,
      ),
    "Duplicate or unordered source evidence.",
  );
  for (const [i, candidate] of data.selectors.entries()) {
    const program = validateIndexSelectorProgram(candidate);
    if (i) {
      const [type, version, name] = data.selectors[i - 1].id;
      const [nextType, nextVersion, nextName] = program.id;
      requireMatching(
        compareIds([type, version, name], [nextType, nextVersion, nextName]) <
          0,
        "Duplicate or unordered selectors.",
      );
    }
    requireMatching(
      data.plans.some(
        ({ plan }) =>
          plan.source === "model" &&
          plan.selector &&
          same(plan.selector.id, program.id),
      ),
      "Unreferenced selector.",
    );
  }
  for (const [i, entry] of data.plans.entries()) {
    requireMatching(
      !i || compareIds(data.plans[i - 1].id, entry.id) < 0,
      "Duplicate or unordered plan IDs.",
    );
    checkPlan(data, entry);
  }
  for (const [i, publication] of data.publications.entries()) {
    requireMatching(
      !i || comparePublications(data.publications[i - 1], publication) < 0,
      "Duplicate or unordered publications.",
    );
    const { binding, target, subgraph, coordinate, signature } = publication;
    const entry = data.plans.find((p) => same(p.id, target));
    requireMatching(
      !!entry &&
        same(bindingTarget(binding, data.packageName), target) &&
        binding.planDigest === entry.plan.planDigest &&
        matchesBinding(binding, entry) &&
        coordinate === `${binding.typeName}.${binding.fieldName}`,
      "Mismatched field binding.",
    );
    const expected = publicationFor(
      subgraph,
      coordinate,
      signature,
      entry,
      binding,
    );
    requireMatching(
      same(publication.positions, expected.positions) &&
        same(publication.codecs, expected.codecs) &&
        same(publication.wireNames, expected.wireNames) &&
        same(publication.example, expected.example) &&
        same(publication.defaults, expected.defaults),
      "Incorrect wire positions, names, codecs, defaults or example.",
    );
  }
  requireMatching(
    catalogDigest(data) === data.catalogDigest,
    "Catalog digest mismatch.",
  );
  return data;
}
