import type { TypeReferenceDefinition } from "../../../document-model/index.js";
import { snapshotArray, snapshotRecord } from "../../kernel/data-properties.js";
import type {
  IndexDependency,
  IndexHandle,
  IndexPath,
  IndexRestriction,
} from "./contract.js";
import { ModelIndexError } from "./model/error.js";
import type { ModelModuleSource } from "./model/plan.js";
import {
  type ModelSchema,
  schemaForModule,
  startsWith,
} from "./model/schema.js";

function checkPath(schema: ModelSchema, path: IndexPath): void {
  let types: TypeReferenceDefinition[] = [
    { kind: "named", name: "$doc", required: true },
  ];
  for (const segment of path) {
    const next = new Map<string, TypeReferenceDefinition>();
    for (let type of types) {
      while (type.kind === "list") type = type.item;
      const variants = schema.variants(type);
      const members = variants.length
        ? variants.map((name) =>
            schema.fields({ kind: "named", name, required: true }),
          )
        : [schema.fields(type)];
      for (const fields of members)
        if (Object.hasOwn(fields, segment)) {
          const member = fields[segment];
          next.set(JSON.stringify(member), member);
        }
    }
    if (!next.size)
      throw new ModelIndexError(
        "PATH",
        "An index restriction names an unknown path.",
        path,
      );
    types = [...next.values()];
  }
}

export function validateIndexRestrictions(
  value: unknown,
  modules?: readonly ModelModuleSource[],
): asserts value is readonly IndexRestriction[] {
  const items = snapshotArray(value, []);
  if (!items.ok)
    throw new ModelIndexError("ACCESS", "Index restrictions must be a list.");
  for (const [i, item] of items.value.entries()) {
    const parsed = snapshotRecord(
      item,
      ["documentType", "version", "deny"],
      [i],
    );
    if (!parsed.ok)
      throw new ModelIndexError(
        "ACCESS",
        "A source restriction must be a plain object.",
        [i],
      );
    const { documentType, version, deny } = parsed.value;
    const denied = snapshotArray(deny, [i, "deny"]);
    if (
      typeof documentType !== "string" ||
      !documentType.trim() ||
      typeof version !== "number" ||
      !Number.isSafeInteger(version) ||
      version < 1 ||
      !denied.ok ||
      !denied.value.length
    )
      throw new ModelIndexError(
        "ACCESS",
        "A restriction needs a type, version and denied paths.",
        [i],
      );
    const module = modules?.find(
      (m) =>
        m.documentModel.global.id === documentType &&
        (m.version ?? 1) === version,
    );
    if (modules && !module)
      throw new ModelIndexError(
        "SOURCE",
        "An index restriction needs its exact source model.",
        [i],
      );
    const schema = module && schemaForModule(module);
    for (const [j, part] of denied.value.entries()) {
      const path = snapshotArray(part, [i, "deny", j]);
      if (
        !path.ok ||
        !path.value.length ||
        path.value.length > 96 ||
        !path.value.every(
          (s): s is string =>
            typeof s === "string" && /^[_a-zA-Z][_a-zA-Z0-9]*$/u.test(s),
        ) ||
        (path.value[0] !== "state" && path.value[0] !== "header")
      )
        throw new ModelIndexError(
          "PATH",
          "A restriction requires a non-empty descriptor path.",
          [i, "deny", j],
        );
      if (schema) checkPath(schema, path.value);
    }
  }
}

export function permitsIndexDependency(
  dependency: IndexDependency,
  restrictions: readonly IndexRestriction[],
): boolean {
  return !restrictions.some(
    (r) =>
      r.documentType === dependency.documentType &&
      r.version === dependency.version &&
      r.deny.some((blocked) =>
        dependency.paths.some(
          (path) => startsWith(path, blocked) || startsWith(blocked, path),
        ),
      ),
  );
}

export function validateIndexAccess(
  handle: IndexHandle,
  restrictions: readonly IndexRestriction[],
): void {
  if (
    !handle.dependencies.every((dependency) =>
      permitsIndexDependency(dependency, restrictions),
    )
  ) {
    throw new ModelIndexError("ACCESS", "Index reads a restricted path.");
  }
}
