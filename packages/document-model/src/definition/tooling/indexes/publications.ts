import { indexPublicationResult } from "@powerhousedao/shared/definition/internal";
import type { IndexId } from "@powerhousedao/shared/definition/internal";
import {
  canonicalDigest,
  canonicalJson,
  compareCodeUnits,
} from "@powerhousedao/shared/definition/kernel";
import type { DefinitionDiagnostic } from "@powerhousedao/shared/document-model";
import { toolingDiagnostics } from "../diagnostic-codes.js";
import type { IndexSource } from "./contract.js";
import { inspectIndex } from "./description.js";
import type {
  IndexBinding,
  IndexExample,
  IndexManifestPlan,
  IndexPublication,
  IndexSubgraph,
} from "./types.js";

function wireExample(binding: IndexBinding, example: IndexExample) {
  const args: Record<string, unknown> = {};
  for (const [slot, name] of Object.entries(binding.scope)) {
    if (Object.hasOwn(example, slot)) args[name] = example[slot];
  }
  if (binding.list) {
    const { limit } = binding.list;
    if ("argument" in limit && limit.omitted === undefined)
      args[limit.argument] = Math.min(limit.max, 10);
    for (const [path, name] of Object.entries(binding.arguments)) {
      const param = path.slice("params.".length);
      const params = example.params;
      if (path === "branch") args[name] = "main";
      else if (
        params &&
        typeof params === "object" &&
        Object.hasOwn(params, param)
      )
        args[name] = Object.getOwnPropertyDescriptor(params, param)?.value;
    }
  } else {
    for (const option of ["eq", "prefix"]) {
      const values = example[option];
      if (Array.isArray(values))
        args[option] = Object.fromEntries(
          values.map((value, index) => [binding.keyNames[index], value]),
        );
    }
    if (example.params) args.params = example.params;
    if (example.cut) args.cut = example.cut;
    if (example.search) {
      const search = example.search;
      args.search =
        typeof search === "object" &&
        "channels" in search &&
        Array.isArray(search.channels)
          ? {
              ...search,
              channels: Object.fromEntries(
                search.channels.map((v, i) => ["c" + i, v]),
              ),
            }
          : search;
    }
  }
  return args;
}

export function publicationFor(
  subgraph: string,
  coordinate: string,
  signature: IndexPublication["signature"],
  entry: IndexManifestPlan,
  binding: IndexBinding,
): IndexPublication {
  const { defaults, example } = inspectIndex(entry);
  return {
    subgraph,
    coordinate,
    signature,
    target: entry.id,
    binding,
    wireNames: binding.keyNames,
    positions: entry.plan.key.map((_, i) => i),
    codecs: entry.plan.key.map((k) => k.codec),
    defaults: {
      ...defaults,
      ...(binding.list && { limit: binding.list.limit }),
    },
    example: wireExample(binding, example),
  };
}

export function comparePublications(
  a: Pick<IndexPublication, "subgraph" | "coordinate">,
  b: Pick<IndexPublication, "subgraph" | "coordinate">,
) {
  return (
    compareCodeUnits(a.subgraph, b.subgraph) ||
    compareCodeUnits(a.coordinate, b.coordinate)
  );
}

export function bindingTarget(
  binding: IndexBinding,
  packageName: string,
): IndexId {
  return binding.plan.length === 3
    ? binding.plan
    : [binding.plan[0] ?? packageName, binding.plan[1]];
}

export function matchesBinding(
  binding: IndexBinding,
  entry: IndexManifestPlan,
) {
  const { plan } = entry;
  const result = indexPublicationResult(plan);
  const required =
    plan.access?.scope === "drive"
      ? [
          "driveId",
          ...Object.values(plan.access.sources ?? {}).map((s) => s.drive),
        ]
      : [];
  const allowed = new Set([
    ...required,
    ...(plan.access?.scope === "drive" ? ["folderId"] : []),
    ...Object.values(plan.access?.sources ?? {}).flatMap((s) =>
      s.folder ? [s.folder] : [],
    ),
  ]);
  return (
    plan.scope === "global" &&
    (!binding.list || (plan.kind === "ordered" && !entry.signature.cut)) &&
    (!entry.signature.search || binding.arguments.search === "search") &&
    (!entry.signature.cut || binding.arguments.cut === "cut") &&
    binding.keyNames.length === plan.key.length &&
    new Set(binding.keyNames).size === plan.key.length &&
    required.every((slot) => Object.hasOwn(binding.scope, slot)) &&
    Object.keys(binding.scope).every((slot) => allowed.has(slot)) &&
    canonicalJson(result) === canonicalJson(binding.result)
  );
}

export function collectPublications(
  subgraphs: readonly IndexSubgraph[],
  packageName: string,
  originals: readonly IndexSource[],
  plans: readonly IndexManifestPlan[],
  diagnostics: DefinitionDiagnostic[],
): IndexPublication[] {
  const publications: IndexPublication[] = [];
  const seen = new Set<string>();
  for (const { name, source, definition } of subgraphs) {
    const { publicationSignature, ...description } = definition;
    if (!description.indexBindings && description.formatVersion === 1) continue;
    const conflict = (coordinate: string, message: string) => {
      diagnostics.push(
        toolingDiagnostics.create({
          code: "PH-DM-INDEX-PUBLICATION",
          definition: { kind: "subgraph", key: name },
          source,
          path: ["indexBindings", ...(coordinate ? [coordinate] : [])],
          message,
          repair:
            "Bind each field to an exported global plan with its exact digest and one distinct wire name per key position.",
        }),
      );
    };
    if (
      description.formatVersion !== 2 ||
      !description.indexBindings ||
      !publicationSignature ||
      publicationSignature !== canonicalDigest(description)
    ) {
      conflict(
        "",
        `${name} does not carry a checked version 2 binding table and publication signature.`,
      );
      continue;
    }
    const bound = { ...description.indexBindings };
    const fields: {
      coordinate: string;
      entry: IndexManifestPlan;
      binding: IndexBinding;
    }[] = [];
    for (const [coordinate, binding] of Object.entries(
      description.indexBindings,
    )) {
      const key = canonicalJson([name, coordinate]);
      if (
        seen.has(key) ||
        coordinate !== `${binding.typeName}.${binding.fieldName}`
      ) {
        conflict(
          coordinate,
          `Duplicate or inconsistent field coordinate ${name}.${coordinate}.`,
        );
        continue;
      }
      seen.add(key);
      if (binding.role !== "data") continue;
      const target = canonicalJson(bindingTarget(binding, packageName));
      const entry = plans.find((p) => canonicalJson(p.id) === target);
      const sourceDigest = originals.find((p) => canonicalJson(p.id) === target)
        ?.plan.planDigest;
      // The catalog has already reported why this declaration failed to
      // bind. A genuinely missing export still needs a publication error.
      if (!entry && sourceDigest !== undefined) continue;
      if (
        !entry ||
        (binding.planDigest !== sourceDigest &&
          binding.planDigest !== entry.plan.planDigest) ||
        !matchesBinding(binding, entry)
      ) {
        conflict(
          coordinate,
          `${name}.${coordinate} has no matching exported plan, digest or result signature for ${target}.`,
        );
        continue;
      }
      const published = { ...binding, planDigest: entry.plan.planDigest };
      bound[coordinate] = published;
      fields.push({ coordinate, entry, binding: published });
    }
    const signature = canonicalDigest({ ...description, indexBindings: bound });
    for (const { coordinate, entry, binding } of fields)
      publications.push(
        publicationFor(name, coordinate, signature, entry, binding),
      );
  }
  return publications.sort(comparePublications);
}
