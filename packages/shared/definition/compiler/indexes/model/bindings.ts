import {
  canonicalJson,
  isAuthoredSchemaName,
} from "../../../kernel/primitives.js";
import type { IndexAccess, IndexField, IndexPath } from "../contract.js";
import { checkName, isList, ModelIndexError, record } from "./error.js";
import { validateModelField } from "./fields.js";
import type {
  ModelBinding,
  ModelIndexSelector,
  ModelList,
  SelectorShape,
  SelectorSignature,
} from "./plan.js";
import { type ModelSchema, platformInput, startsWith } from "./schema.js";

export function accessOf(value: unknown): IndexAccess {
  const options = record(
    value,
    ["access"],
    ["audience", "scope", "require", "traversal"],
    "ACCESS",
  );
  if (
    Object.hasOwn(options, "audience") &&
    (typeof options.audience !== "string" ||
      !options.audience.trim() ||
      options.audience !== options.audience.trim())
  ) {
    throw new ModelIndexError("ACCESS", "Select a nonempty audience name.", [
      "access",
      "audience",
    ]);
  }
  const audience =
    typeof options.audience === "string" ? { audience: options.audience } : {};
  if ("scope" in options || "require" in options || "traversal" in options) {
    const traversal = "traversal" in options ? options.traversal : "direct";
    if (
      options.scope !== "drive" ||
      options.require !== "read" ||
      (traversal !== "direct" && traversal !== "descendants")
    ) {
      throw new ModelIndexError(
        "ACCESS",
        "Container access requires drive scope, read permission and a valid traversal.",
        ["access"],
      );
    }
    return { ...audience, scope: "drive", require: "read", traversal };
  }
  if (!audience.audience)
    throw new ModelIndexError(
      "ACCESS",
      "Declare an audience or a drive requirement.",
      ["access"],
    );
  return audience;
}

const roots = ["header", "state.document", "state.global", "state.local"];
export function validatePath(path: IndexPath): void {
  if (
    !isList(path) ||
    !path.length ||
    path.length > 96 ||
    !path.every(isAuthoredSchemaName)
  ) {
    throw new ModelIndexError(
      "PATH",
      "Expected a finite list of schema field names.",
    );
  }
  const root = path[0] === "header" ? "header" : path.slice(0, 2).join(".");
  if (
    !roots.includes(root) ||
    (root === "header" &&
      path.length > 1 &&
      (path.length !== 2 ||
        ![
          "id",
          "documentType",
          "name",
          "branch",
          "createdAtUtcIso",
          "slug",
        ].includes(path[1]))) ||
    (root === "state.document" &&
      path.length > 2 &&
      (path.length !== 3 || path[2] !== "version"))
  ) {
    throw new ModelIndexError(
      "ACCESS",
      "The requested path contains unapproved metadata or state.",
      path,
    );
  }
}

export function validateBinding(
  binding: ModelBinding,
  lists: readonly ModelList[],
): void {
  const { alias, path, optional } = binding;
  validatePath(path);
  const parent = lists.find((_, i) => alias === "item" + i);
  if (alias !== "doc" && (!parent || !startsWith(path, parent.path)))
    throw new ModelIndexError(
      "REFERENCE",
      "The path escapes its item binding.",
      path,
    );
  const scope = parent?.path.length ?? (path[0] === "header" ? 1 : 2);
  if (
    !isList(optional) ||
    !optional.every(
      (index, i) =>
        Number.isSafeInteger(index) &&
        index >= scope &&
        index < path.length &&
        (i === 0 || index > optional[i - 1]),
    )
  ) {
    throw new ModelIndexError(
      "PATH",
      "Invalid optional field positions.",
      path,
    );
  }
}

export function validateLists(
  each: readonly ModelList[],
  maxPairs: number | undefined,
  schema?: ModelSchema,
) {
  const paired = maxPairs !== undefined;
  if (
    paired &&
    (!Number.isSafeInteger(maxPairs) || maxPairs < 1 || each.length !== 2)
  ) {
    throw new ModelIndexError(
      "LIMIT",
      "A pair expansion needs two lists and a positive maximum.",
      ["maxPairs"],
    );
  }
  if (!isList(each) || each.length > 32)
    throw new ModelIndexError("LIMIT", "Unsupported list depth.", ["each"]);
  for (const [i, binding] of each.entries()) {
    record(
      binding,
      ["each", i],
      ["path", "alias", "nullableItems", "optional"],
    );
    validateBinding(binding, each.slice(0, i));
    if (
      platformInput(binding.path) ||
      binding.path.length <= 2 ||
      binding.alias !== (paired || i === 0 ? "doc" : "item" + (i - 1)) ||
      typeof binding.nullableItems !== "boolean"
    ) {
      throw new ModelIndexError(
        "REFERENCE",
        "Bind nested collections on their parent item.",
        binding.path,
      );
    }
    if (schema) {
      const observed = schema.list(
        schema.locate(binding.path, binding.alias, each.slice(0, i)),
      );
      if (canonicalJson(observed) !== canonicalJson(binding))
        throw new ModelIndexError(
          "SOURCE",
          "The list binding disagrees with the source schema.",
          binding.path,
        );
    }
  }
}

function validateSignature(
  signature: SelectorSignature,
  paths: readonly IndexPath[],
  schema?: ModelSchema,
) {
  record(signature, ["selector", "signature"], ["bindings", "types"]);
  const { bindings, types } = signature;
  record(types, ["selector", "signature", "types"]);
  if (!isList(bindings) || paths.length !== bindings.length)
    throw new ModelIndexError(
      "SELECTOR",
      "The declared inputs and signature must match.",
    );
  const names = new Set<string>();
  function checkShape(shape: SelectorShape, path: IndexPath) {
    if (shape.kind === "scalar") {
      record(shape, path, ["kind", "field"]);
      validateModelField(shape.field, path);
      return;
    }
    if (typeof shape.nullable !== "boolean")
      throw new ModelIndexError("INPUT", "Expected a nullable marker.", path);
    switch (shape.kind) {
      case "opaque":
        record(shape, path, ["kind", "nullable"]);
        return;
      case "list":
        record(shape, path, ["kind", "nullable", "item"]);
        return checkShape(shape.item, path);
      case "object": {
        record(shape, path, ["kind", "nullable", "name"]);
        const { name } = shape;
        if (typeof name !== "string" || !Object.hasOwn(types, name))
          throw new ModelIndexError("INPUT", "Unknown input record.", path);
        if (names.has(name)) return;
        names.add(name);
        const type = types[name];
        if ("variants" in type) {
          record(type, path, ["variants"]);
          if (
            !isList(type.variants) ||
            !type.variants.length ||
            new Set(type.variants).size !== type.variants.length
          )
            throw new ModelIndexError("INPUT", "Invalid input variants.", path);
          for (const variant of type.variants)
            checkShape(
              { kind: "object", name: variant, nullable: false },
              path,
            );
        } else {
          record(type, path, ["fields"]);
          record(type.fields, path);
          for (const [key, field] of Object.entries(type.fields)) {
            if (!isAuthoredSchemaName(key))
              throw new ModelIndexError(
                "INPUT",
                "Invalid input field name.",
                path,
              );
            checkShape(field, [...path, key]);
          }
        }
        break;
      }
      default:
        throw new ModelIndexError("INPUT", "Unknown selector signature.", path);
    }
  }
  for (const [i, binding] of bindings.entries()) {
    record(
      binding,
      ["selector", "bindings", i],
      ["path", "alias", "optional", "shape"],
    );
    validateBinding(binding, []);
    if (canonicalJson(binding.path) !== canonicalJson(paths[i]))
      throw new ModelIndexError(
        "SELECTOR",
        "Selector input paths do not match the signature.",
      );
    const platform = platformInput(binding.path);
    if (
      platform &&
      (binding.optional.length ||
        canonicalJson(platform.shape) !== canonicalJson(binding.shape) ||
        (platform.shape.kind === "object" &&
          canonicalJson({ fields: platform.fields }) !==
            canonicalJson(types[platform.name])))
    ) {
      throw new ModelIndexError(
        "ACCESS",
        "The selector input differs from approved metadata.",
        binding.path,
      );
    }
    checkShape(binding.shape, binding.path);
  }
  if (
    Object.keys(types).length !== names.size ||
    (schema &&
      canonicalJson(signature) !== canonicalJson(schema.signature(paths)))
  ) {
    throw new ModelIndexError(
      "SOURCE",
      "The selector inputs disagree with the source schema.",
    );
  }
}

export function selectorOf(
  draft: Omit<ModelIndexSelector, "id">,
  id: ModelIndexSelector["id"],
  schema?: ModelSchema,
): ModelIndexSelector {
  const { revision, signature, programDigest, reads, inputs } = draft;
  if (
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    (programDigest !== undefined &&
      !/^sha256:[a-f0-9]{64}$/.test(programDigest))
  ) {
    throw new ModelIndexError(
      "REVISION",
      "Invalid selector revision or program digest.",
      ["selector"],
    );
  }
  const paths: IndexPath[] = [];
  if (reads && !inputs && isList(reads)) {
    if (
      !reads.every((root) => roots.includes(root)) ||
      new Set(reads).size !== reads.length
    )
      throw new ModelIndexError("ACCESS", "Use distinct approved roots.", [
        "reads",
      ]);
    paths.push(...[...reads].sort().map((root) => root.split(".")));
  } else if (inputs && !reads) {
    record(inputs, ["inputs"]);
    for (const alias of Object.keys(inputs).sort()) {
      checkName(alias, ["inputs", alias]);
      paths.push(inputs[alias]);
    }
  }
  if (!paths.length)
    throw new ModelIndexError(
      "SELECTOR",
      "Choose exactly one nonempty inputs or reads declaration.",
    );
  paths.forEach(validatePath);
  validateSignature(signature, paths, schema);
  return {
    id,
    revision,
    runtime: 1,
    decoder: 1,
    signature,
    ...(programDigest && { programDigest }),
    ...(reads ? { reads: [...reads].sort() } : { inputs }),
  };
}

export function identityFields(
  id: IndexField | readonly IndexField[],
): readonly IndexField[] {
  const fields = isList(id) ? id : [id];
  if (
    !fields.length ||
    fields.some((field) => field.nullable || field.codec !== "text-v1")
  ) {
    throw new ModelIndexError(
      "IDENTITY",
      "Every item needs a required string-like ID.",
      ["id"],
    );
  }
  return fields;
}
