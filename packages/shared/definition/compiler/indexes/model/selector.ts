import type { DefinitionPath } from "../../../../document-model/index.js";
import { canonicalJson } from "../../../kernel/primitives.js";
import type { IndexField } from "../contract.js";
import { compareIndexValues } from "../values.js";
import { array, ModelIndexError, record } from "./error.js";
import { decodeScalar, member, readPath } from "./input.js";
import type {
  ModelIndexOptions,
  ModelIndexPlan,
  ModelIndexSelector,
  SelectorShape,
} from "./plan.js";

const stringField: IndexField = {
  type: "String",
  codec: "text-v1",
  nullable: false,
};
const opaque: SelectorShape = { kind: "opaque", nullable: true };

function dictionary(): Record<string, unknown> {
  return Object.create(null) as Record<string, unknown>;
}

function decode(
  document: unknown,
  selector: ModelIndexSelector,
  limits: Required<NonNullable<ModelIndexOptions["limits"]>>,
): unknown {
  const { types, bindings } = selector.signature;
  let remaining = limits.items;
  const ancestors = new Set<object>();
  function read(
    value: unknown,
    shape: SelectorShape,
    path: DefinitionPath,
  ): unknown {
    if (!value || typeof value !== "object") return copy(value, shape, path);
    if (ancestors.has(value))
      throw new ModelIndexError(
        "INPUT",
        "Selector inputs cannot contain cycles.",
        path,
      );
    ancestors.add(value);
    const decoded = copy(value, shape, path);
    ancestors.delete(value);
    return decoded;
  }
  function copy(
    value: unknown,
    shape: SelectorShape,
    path: DefinitionPath,
  ): unknown {
    if (--remaining < 0 || path.length > 128)
      throw new ModelIndexError(
        "LIMIT",
        "The selector input exceeds the supported size or depth.",
        path,
      );
    if (shape.kind === "scalar")
      return decodeScalar(shape.field, { value, path });
    if (value === null && shape.nullable) return null;
    if (
      shape.kind === "list" ||
      (shape.kind === "opaque" && Array.isArray(value))
    ) {
      if (!Array.isArray(value))
        throw new ModelIndexError("INPUT", "Expected a list.", path);
      if (value.length > remaining)
        throw new ModelIndexError(
          "LIMIT",
          "The list exceeds the selector input limit.",
          path,
        );
      const item = shape.kind === "list" ? shape.item : opaque;
      return Object.freeze(
        array(value, path).map((entry, i) => read(entry, item, [...path, i])),
      );
    }
    if (
      shape.kind === "opaque" &&
      (typeof value === "string" ||
        typeof value === "boolean" ||
        (typeof value === "number" && Number.isFinite(value)))
    ) {
      return typeof value === "string"
        ? decodeScalar(stringField, { value, path })
        : value === 0
          ? 0
          : value;
    }
    const source =
      shape.kind === "object" && shape.name === "$header"
        ? value
        : record(value, path);
    const result = dictionary();
    let fields: Readonly<Record<string, SelectorShape>>;
    if (shape.kind === "object") {
      let type = types[shape.name];
      if ("variants" in type) {
        const name = member(source, "__typename", [...path, "__typename"]);
        if (
          typeof name !== "string" ||
          !type.variants.includes(name) ||
          !("fields" in types[name])
        )
          throw new ModelIndexError(
            "INPUT",
            "Expected a declared variant discriminator.",
            [...path, "__typename"],
          );
        type = types[name];
        result.__typename = name;
      }
      if (!("fields" in type))
        throw new ModelIndexError(
          "INPUT",
          "Expected a concrete input record.",
          path,
        );
      fields = type.fields;
    } else {
      fields = Object.fromEntries(
        Object.keys(record(source, path)).map((key) => [key, opaque]),
      );
    }
    const keys = Object.keys(fields).sort((a, b) =>
      compareIndexValues(stringField, a, b),
    );
    for (const key of keys) {
      decodeScalar(stringField, { value: key, path });
      const field = fields[key];
      const child = member(source, key, [...path, key]);
      if (
        child === undefined &&
        (field.kind === "scalar" ? field.field.nullable : field.nullable)
      )
        continue;
      result[key] = read(child, field, [...path, key]);
    }
    return Object.freeze(result);
  }
  const input = dictionary();
  const state = dictionary();
  const aliases = Object.keys(selector.inputs ?? {}).sort();
  for (const [i, binding] of bindings.entries()) {
    const { path, value } = readPath(document, binding);
    const decoded =
      value == null && binding.optional.length
        ? null
        : read(value, binding.shape, path);
    if (selector.inputs) input[aliases[i]] = decoded;
    else if (path[0] === "header") input.header = decoded;
    else state[path[1]] = decoded;
  }
  if (Object.keys(state).length) input.state = Object.freeze(state);
  return Object.freeze(input);
}

const encoder = new TextEncoder();
function transfer(value: unknown, max: number) {
  const json = canonicalJson(value);
  if (encoder.encode(json).length > max)
    throw new ModelIndexError(
      "LIMIT",
      "The selector transfer exceeds its byte budget.",
    );
  return json;
}

export async function executeSelector(
  plan: ModelIndexPlan,
  selector: ModelIndexSelector,
  document: unknown,
  options: ModelIndexOptions,
  limits: Required<NonNullable<ModelIndexOptions["limits"]>>,
): Promise<unknown> {
  const { selectorExecutor, signal } = options;
  if (!selectorExecutor || !selector.programDigest) {
    throw new ModelIndexError(
      "CAPABILITY",
      "A verified selector program and isolated executor are required.",
    );
  }
  const input = decode(document, selector, limits);
  transfer(input, limits.bytes);
  try {
    const run = async () => {
      signal?.throwIfAborted();
      const output = await selectorExecutor({
        handle: plan,
        selector,
        input,
        signal,
      });
      signal?.throwIfAborted();
      return transfer(output, limits.bytes);
    };
    const first = await run();
    if (first !== (await run()))
      throw new ModelIndexError(
        "SELECTOR",
        "Selector output diverged on repeated execution.",
      );
    return JSON.parse(first);
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof ModelIndexError) throw error;
    throw new ModelIndexError(
      "SELECTOR",
      "The isolated selector failed or returned a non-data result.",
      ["select"],
    );
  }
}
