import { indexDigest } from "document-model";
import type {
  SubgraphDefinition,
  TypeReferenceDefinition,
} from "@powerhousedao/shared/document-model";
import type { IndexPublication } from "./request.js";

type Definition = Extract<SubgraphDefinition, { schemaKind: "typed" }>;

// Whole-publication verification runs before this projection. Approvals and
// cursors depend only on the container, this field and the types it reaches.
export function coordinateSignatures(definition: Definition) {
  const signatures = new Map<string, string>();
  const types = new Map(definition.types.map((type) => [type.name, type]));
  for (const [coordinate, binding] of Object.entries(
    definition.indexBindings ?? {},
  )) {
    const root = definition.entries.find(
      (entry) =>
        entry.kind === "query" && entry.fieldName === binding.container,
    );
    const invalid = () =>
      new Error(
        "PH-DM-INDEX-BINDING: Incomplete definition of " + coordinate + ".",
      );
    if (
      root?.kind !== "query" ||
      root.access.kind !== "index" ||
      root.returns.kind !== "named"
    )
      throw invalid();
    const parent = types.get(root.returns.name);
    if (parent?.kind !== "object") throw invalid();
    const field =
      binding.role === "container"
        ? null
        : parent.fields.find((f) => f.name === binding.fieldName);
    if (field === undefined || (field && parent.name !== binding.typeName))
      throw invalid();
    const reachable = new Set<string>();
    function collect(type: TypeReferenceDefinition) {
      if (type.kind === "list") collect(type.item);
      else reachable.add(type.name);
    }
    for (const arg of root.args) collect(arg.type);
    if (field) {
      collect(field.type);
      for (const arg of field.args ?? []) collect(arg.type);
    }
    for (const name of reachable) {
      const type = types.get(name);
      if (!type) continue;
      if (type.kind === "union")
        for (const member of type.members) reachable.add(member);
      if (type.kind === "interface") {
        for (const member of types.values())
          if ("implements" in member && member.implements?.includes(name))
            reachable.add(member.name);
      }
      if ("implements" in type)
        for (const base of type.implements ?? []) reachable.add(base);
      if ("fields" in type)
        for (const item of type.fields) {
          collect(item.type);
          if ("args" in item)
            for (const arg of item.args ?? []) collect(arg.type);
        }
    }
    signatures.set(
      coordinate,
      indexDigest([
        definition.name,
        definition.formatVersion,
        definition.compositionPolicy,
        definition.federationProfile,
        root,
        { ...parent, fields: field ? [field] : [] },
        binding,
        Array.from(reachable)
          .sort()
          .map(
            (name) =>
              types.get(name) ??
              definition.scalars.find((s) => s.name === name) ??
              name,
          ),
        definition.entries.filter(
          (entry) => "typeName" in entry && reachable.has(entry.typeName),
        ),
      ]),
    );
  }
  return signatures;
}

export function samePublications(
  previous: readonly IndexPublication[],
  current: readonly IndexPublication[],
  selected?: ReadonlySet<string>,
): boolean {
  if (!selected) {
    return (
      previous.length === current.length &&
      previous.every((p) =>
        current.some((q) => q.name === p.name && q.signature === p.signature),
      )
    );
  }
  for (const coordinate of selected) {
    const before = previous.filter((p) => p.bindings.has(coordinate));
    const after = current.filter((p) => p.bindings.has(coordinate));
    if (
      before.length !== 1 ||
      after.length !== 1 ||
      before[0].name !== after[0].name ||
      before[0].signatures.get(coordinate) !==
        after[0].signatures.get(coordinate)
    )
      return false;
  }
  return true;
}
