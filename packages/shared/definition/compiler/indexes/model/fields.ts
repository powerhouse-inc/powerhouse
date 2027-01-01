import type { DefinitionPath } from "../../../../document-model/index.js";
import {
  isFieldDescriptor,
  isTypeDescriptor,
  referenceResolver,
} from "../../../dsl/descriptor-registry.js";
import type { EnumDescriptor, ScalarDescriptor } from "../../../dsl/types.js";
import { canonicalJson, isEnumValueName } from "../../../kernel/primitives.js";
import type { IndexField, IndexKeyField } from "../contract.js";
import { array, ModelIndexError, record } from "./error.js";

const codecs = new Map([
  ["String", "text-v1"],
  ["ID", "text-v1"],
  ["OID", "text-v1"],
  ["PHID", "text-v1"],
  ["Boolean", "boolean-v1"],
  ["Int", "int-v1"],
  ["Float", "float-v1"],
  ["Date", "date-v1"],
  ["DateTime", "datetime-v1"],
  ["CalendarDay", "day-v1"],
]);

export function scalarField(type: string, nullable = false): IndexField {
  const codec = codecs.get(type);
  if (!codec)
    throw new ModelIndexError(
      "CAPABILITY",
      `No index codec is registered for scalar ${type}.`,
    );
  return { type, codec, nullable };
}

export function enumField(
  type: string,
  symbols: readonly string[],
  nullable: boolean,
): IndexField {
  const values = [...symbols].sort();
  if (
    values.length === 0 ||
    !values.every(isEnumValueName) ||
    new Set(values).size !== values.length
  ) {
    throw new ModelIndexError("INPUT", `Invalid enum domain ${type}.`);
  }
  return {
    type,
    codec: "enum-v1",
    nullable,
    enumValues: values,
    enumOrder: values,
  };
}

export function indexFieldForDescriptor(
  descriptor: unknown,
  documentType = "",
  version = 1,
): IndexField {
  if (isFieldDescriptor(descriptor) && descriptor.kind === "scalar") {
    const field = descriptor as ScalarDescriptor<unknown, unknown>;
    return scalarField(field.scalarName, !field.required);
  }
  const reference = isFieldDescriptor(descriptor) && descriptor.kind === "ref";
  const target = reference ? referenceResolver(descriptor)?.() : descriptor;
  if (isTypeDescriptor(target) && target.kind === "enum") {
    const domain = target as EnumDescriptor;
    const type = documentType
      ? `${documentType}@${version}/${domain.name}`
      : domain.name;
    return enumField(
      type,
      domain.values.map((value) => value.name),
      reference && !descriptor.required,
    );
  }
  throw new ModelIndexError(
    "INPUT",
    "Expected a scalar descriptor, enum or enum reference.",
    [],
    [],
    {
      expected: "scalar descriptor, enum or enum reference",
      repair:
        "Declare the output type with a descriptor such as ph.String() or a named enum.",
    },
  );
}

export function sameDomain(
  a: IndexField,
  b: IndexField,
  ordered = true,
): boolean {
  return (
    a.codec === b.codec &&
    (a.codec !== "enum-v1" ||
      (a.type === b.type &&
        canonicalJson(a.enumValues) === canonicalJson(b.enumValues) &&
        (!ordered ||
          canonicalJson(a.enumOrder) === canonicalJson(b.enumOrder)))) &&
    a.precision === b.precision &&
    a.scale === b.scale
  );
}

export function orderedFields(
  fields: readonly IndexField[],
  order: unknown,
  path: DefinitionPath,
): IndexKeyField[] {
  const options =
    order === undefined ? fields.map(() => "asc") : array(order, path, "ORDER");
  if (options.length !== fields.length)
    throw new ModelIndexError(
      "ORDER",
      "The order must have one entry per key component.",
      path,
    );
  return fields.map((field, i) => {
    const input = options[i];
    const at = [...path, i];
    const option =
      typeof input === "string"
        ? { direction: input }
        : record(input, at, ["direction", "nulls", "enumOrder"], "ORDER");
    const direction = Object.hasOwn(option, "direction")
      ? option.direction
      : "asc";
    const nulls = Object.hasOwn(option, "nulls") ? option.nulls : "skip";
    if (
      (direction !== "asc" && direction !== "desc") ||
      (nulls !== "skip" && nulls !== "first" && nulls !== "last")
    ) {
      throw new ModelIndexError(
        "ORDER",
        "Expected asc or desc and skip, first or last.",
        at,
      );
    }
    if (!Object.hasOwn(option, "enumOrder"))
      return { ...field, direction, nulls };
    const orderPath = [...at, "enumOrder"];
    if (!field.enumValues)
      throw new ModelIndexError(
        "ORDER",
        `Key component ${i} is a ${field.type} and has no enum symbols.`,
        orderPath,
        [],
        {
          repair:
            "Remove enumOrder from this component or use an enum-valued key.",
        },
      );
    const symbols: string[] = [];
    const remaining = new Set(field.enumValues);
    const expected = `A permutation of ${field.enumValues.join(", ")}`;
    for (const [slot, symbol] of array(
      option.enumOrder,
      orderPath,
      "ORDER",
    ).entries()) {
      if (typeof symbol !== "string" || !remaining.delete(symbol)) {
        const duplicate =
          typeof symbol === "string" && symbols.includes(symbol);
        throw new ModelIndexError(
          "ORDER",
          `Key component ${i} contains ${duplicate ? "a repeated" : "an unknown"} enum symbol at position ${slot}.`,
          [...orderPath, slot],
          [],
          {
            expected,
            received: typeof symbol === "string" ? symbol : typeof symbol,
            repair: `List every symbol of ${field.type} exactly once. Use ${field.enumValues.join(", ")} in the intended order.`,
          },
        );
      }
      symbols.push(symbol);
    }
    if (remaining.size)
      throw new ModelIndexError(
        "ORDER",
        `Key component ${i} omits ${[...remaining].join(", ")}.`,
        orderPath,
        [],
        {
          expected,
          repair: `Add ${[...remaining].join(", ")} to the order of this component.`,
        },
      );
    return { ...field, direction, nulls, enumOrder: symbols };
  });
}

export function validateModelField(
  field: IndexField | null | undefined,
  path: DefinitionPath,
): void {
  if (
    !field ||
    typeof field.nullable !== "boolean" ||
    typeof field.type !== "string"
  ) {
    throw new ModelIndexError("INPUT", "Invalid output descriptor.", path);
  }
  const canonical =
    field.codec === "enum-v1"
      ? enumField(field.type, field.enumValues ?? [], field.nullable)
      : scalarField(field.type, field.nullable);
  if (canonicalJson(field) !== canonicalJson(canonical))
    throw new ModelIndexError(
      "INPUT",
      "The declared field does not match its codec.",
      path,
    );
}
