import {
  canonicalJson,
  snapshotRecord,
} from "@powerhousedao/shared/definition/kernel";
import type { DefinitionDiagnostic } from "@powerhousedao/shared/document-model";
import { readPlan } from "./contract.js";
import { collectPublications } from "./publications.js";
import type { IndexManifest, IndexSubgraph } from "./types.js";

function equal(actual: unknown, expected: unknown) {
  try {
    return canonicalJson(actual) === canonicalJson(expected);
  } catch {
    return false;
  }
}

function own(object: unknown, key: string): unknown {
  if (!object || typeof object !== "object") return;
  return Object.getOwnPropertyDescriptor(object, key)?.value;
}

type Namespace = Readonly<Record<string, unknown>>;
type ApplicationEntries = {
  readonly root?: Namespace;
  readonly reactor?: Namespace;
};

/** Connect consumes a version array while the models entry exports named modules. */
function applicationProblems(
  manifest: IndexManifest,
  namespace: Namespace,
  entry: Namespace,
) {
  const issues: string[] = [];
  const models = own(entry, "documentModels");
  const names = ["indexes", "indexRestrictions", "indexSelectorPrograms"];
  if (
    models === undefined &&
    !names.some((name) => own(entry, name) !== undefined)
  )
    return issues;

  let needsOwner = false;
  for (const name of names) {
    const checked = own(namespace, name);
    const supplied = own(entry, name);
    if (checked === undefined && supplied === undefined) continue;
    needsOwner = true;
    if (!equal(supplied, checked))
      issues.push(
        `re-export ${name} from the checked ./document-models entry.`,
      );
  }
  if (models === undefined) return issues;
  if (
    needsOwner &&
    own(own(entry, "manifest"), "name") !== manifest.packageName
  )
    issues.push(`manifest.name must identify ${manifest.packageName}.`);
  if (!Array.isArray(models))
    return [...issues, "Expected a documentModels array."];

  const expected = new Map<string, unknown>();
  for (const { id, handle } of manifest.plans) {
    if (id.length !== 3) continue;
    expected.set(
      `${id[0]}@${id[1]}`,
      own(own(namespace, handle.exportPath[0]), "indexes"),
    );
  }
  const found = new Set<string>();
  for (const model of models) {
    const type = own(own(own(model, "documentModel"), "global"), "id");
    const version = own(model, "version") ?? 1;
    if (typeof type !== "string" || typeof version !== "number") {
      issues.push("Invalid documentModels entry.");
      continue;
    }
    const identity = `${type}@${version}`;
    const supplied = own(model, "indexes");
    if (expected.has(identity)) {
      found.add(identity);
      if (!equal(supplied, expected.get(identity)))
        issues.push(
          `documentModels exports different indexes for ${identity}.`,
        );
    } else if (supplied !== undefined && !equal(supplied, {})) {
      issues.push(`documentModels exports unverified indexes for ${identity}.`);
    }
  }
  for (const identity of expected.keys())
    if (!found.has(identity))
      issues.push(`documentModels is missing ${identity}.`);
  return issues;
}

export function verifyIndexExports(
  manifest: IndexManifest,
  namespace: Namespace,
  subgraphs?: readonly IndexSubgraph[],
  entries: ApplicationEntries = {},
): string[] {
  const problems: string[] = [];
  const expected = new Map<string, Record<string, unknown>>();
  for (const { id, handle, plan } of manifest.plans) {
    const name = id.length === 3 ? handle.exportPath[0] : "";
    const plans = expected.get(name) ?? {};
    plans[plan.name] = plan;
    expected.set(name, plans);
  }
  if (manifest.exportsRestrictions && !expected.has("")) expected.set("", {});
  if (!expected.has("") && own(namespace, "indexes") !== undefined)
    problems.push("Unexpected package index collection.");
  for (const [name, plans] of expected) {
    const module = name ? own(namespace, name) : namespace;
    const map = snapshotRecord(own(module, "indexes"), undefined, []);
    const path = name ? name + ".indexes" : "indexes";
    if (!map.ok) {
      problems.push(`Missing or invalid ${path} collection.`);
      continue;
    }
    if (!equal(Object.keys(map.value).sort(), Object.keys(plans).sort()))
      problems.push(`${path} exports the wrong plan names.`);
    for (const [key, plan] of Object.entries(plans)) {
      const actual = readPlan(map.value[key]);
      if (!actual || !equal(actual, plan)) {
        problems.push(`${path}.${key} differs from the checked plan.`);
        continue;
      }
      if (
        name &&
        (own(module, "version") !== actual.version ||
          own(own(own(module, "documentModel"), "global"), "id") !==
            actual.documentType)
      ) {
        problems.push(`${path}.${key} is attached to the wrong model version.`);
      }
    }
  }
  for (const name of Object.keys(namespace)) {
    if (expected.has(name)) continue;
    const item = own(namespace, name);
    const map = own(item, "indexes");
    if (
      map &&
      typeof map === "object" &&
      Object.keys(map).length &&
      own(item, "documentModel") !== undefined
    )
      problems.push(`${name}.indexes exposes an unverified model plan.`);
  }
  const restrictions = own(namespace, "indexRestrictions");
  if (
    manifest.exportsRestrictions
      ? !equal(restrictions, manifest.restrictions)
      : restrictions !== undefined
  )
    problems.push(
      "The indexRestrictions export differs from the checked source.",
    );
  const selectors = own(namespace, "indexSelectorPrograms");
  if (
    manifest.selectors.length
      ? !equal(selectors, manifest.selectors)
      : selectors !== undefined
  )
    problems.push(
      "The indexSelectorPrograms export differs from the checked selector artifacts.",
    );
  if (subgraphs !== undefined) {
    const diagnostics: DefinitionDiagnostic[] = [];
    const bindings = collectPublications(
      subgraphs,
      manifest.packageName,
      manifest.plans,
      manifest.plans,
      diagnostics,
    );
    if (diagnostics.length || !equal(bindings, manifest.publications))
      problems.push(
        "The published schema or managed field bindings differ from the checked package.",
      );
  }
  for (const [name, entry] of Object.entries(entries))
    for (const issue of applicationProblems(manifest, namespace, entry))
      problems.push(`${name} entry: ${issue}`);
  return problems;
}
