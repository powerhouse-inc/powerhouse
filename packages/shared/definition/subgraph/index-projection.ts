import type { SubgraphIndexProjectionPath } from "../../document-model/index.js";
import type { IndexField, IndexHandle } from "../compiler/indexes/contract.js";
import { referenceResolver } from "../dsl/descriptor-registry.js";
import { snapshotFieldMap } from "../dsl/field-options.js";
import type {
  AnyFieldDescriptor,
  EnumDescriptor,
  ObjectDescriptor,
} from "../dsl/types.js";
import { canonicalDigest } from "../kernel/primitives.js";
import { indexHitShapes } from "./index-schema.js";

type Reference = {
  path: SubgraphIndexProjectionPath;
  field: Pick<IndexField, "type" | "enumValues" | "nullable">;
};

function compatible({ field }: Reference, target: AnyFieldDescriptor) {
  if (field.nullable && target.required) return false;
  if (target.identity.kind === "scalar") {
    const type = ["Int", "Boolean", "Float"].includes(field.type)
      ? field.type
      : "String";
    return type === target.identity.name;
  }
  const ref = referenceResolver(target)?.();
  if (ref?.kind !== "enum" || !field.enumValues) return false;
  const symbols = (ref as EnumDescriptor).values.map((value) => value.name);
  return (
    ref.name === field.type.slice(field.type.lastIndexOf("/") + 1) &&
    field.enumValues.length === symbols.length &&
    field.enumValues.every((symbol, i) => symbol === symbols[i])
  );
}

export function indexProjection(
  handle: IndexHandle,
  row: AnyFieldDescriptor,
  map: (hit: unknown) => unknown,
) {
  const target = referenceResolver(row)?.();
  if (target?.kind !== "object")
    throw new TypeError("A list projection needs a named row object.");
  const fields = (target as ObjectDescriptor).fields;
  const refs = new WeakMap<object, Reference>();
  const token = (path: Reference["path"], field: Reference["field"]) => {
    const ref = Object.freeze(Object.create(null) as object);
    refs.set(ref, { path, field });
    return ref;
  };
  const string = { type: "String", nullable: false };
  const shapes = indexHitShapes(handle);
  const hit = Object.freeze({
    key: Object.freeze(
      handle.key.map((field, i) =>
        token(["key", i], {
          ...field,
          nullable: field.nullable && field.nulls !== "skip",
        }),
      ),
    ),
    value: Object.freeze(
      Object.fromEntries(
        Object.entries(handle.include).map(([key, field]) => [
          key,
          token(["value", key], field),
        ]),
      ),
    ),
    ...(shapes.every((shape) => shape.document) && {
      documentId: token(["documentId"], string),
    }),
    ...(shapes.every((shape) => shape.branch) && {
      branch: token(["branch"], string),
    }),
    ...(shapes.every((shape) => shape.item === "scalar") && {
      itemId: token(["itemId"], string),
    }),
    ...(handle.mode === "union" && {
      arm: token(["arm"], { type: "Int", nullable: false }),
    }),
  });
  const selected = snapshotFieldMap(map(hit), ["list", "map"]);
  if (Object.keys(selected).length !== Object.keys(fields).length) {
    throw new TypeError("Project each declared row field exactly once.");
  }
  const projection = Object.fromEntries(
    Object.keys(fields)
      .sort()
      .map((key) => {
        const value = selected[key];
        const source =
          value && typeof value === "object" ? refs.get(value) : undefined;
        if (!source || !compatible(source, fields[key])) {
          throw new TypeError(
            "Select one compatible hit value for " + key + ".",
          );
        }
        return [key, source.path] as const;
      }),
  );
  return { projection, mapper: canonicalDigest(projection) };
}
