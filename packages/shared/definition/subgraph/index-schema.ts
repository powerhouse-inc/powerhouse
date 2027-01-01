import { indexReadSignature } from "../compiler/indexes/signature.js";
import { requestFields, hybridRanking } from "./index-requests.js";
import type {
  IndexField,
  IndexHandle,
  IndexParameter,
} from "../compiler/indexes/contract.js";
import { ph } from "../dsl/field.js";
import type {
  AnyFieldDescriptor,
  EnumDescriptor,
  ObjectDescriptor,
  ObjectFields,
} from "../dsl/types.js";
import { canonicalJson } from "../kernel/primitives.js";

const direction = ph.enum("IndexDirection", { values: ["ASC", "DESC"] });
const coverage = ph.enum("IndexCoverage", { values: ["EVENTUAL", "COMPLETE"] });
const controls = {
  direction: ph.ref(direction),
  branch: ph.String(),
  consistency: ph.ref(coverage),
  snapshot: ph.Boolean(),
  failOnProjectionError: ph.Boolean(),
  limit: ph.Int(),
  cursor: ph.String(),
  consistencyToken: ph.String(),
  timeoutMs: ph.Int(),
};

function input(name: string, fields: ObjectFields, required = false) {
  return ph.ref(ph.input(name, { fields }), { required });
}

function output(name: string, fields: ObjectFields) {
  return ph.ref(ph.object(name, { fields }), { required: true });
}

function sorted<T>(fields: Readonly<Record<string, T>>) {
  return Object.keys(fields)
    .sort()
    .map((name) => [name, fields[name]] as const);
}

export function indexHitShapes(handle: IndexHandle) {
  const arms = handle.arms ?? [
    {
      mode:
        handle.dependencies[0]?.kind === "drive-folder"
          ? "folder"
          : handle.mode,
      itemId: handle.itemId,
    },
  ];
  if (handle.mode === "union" ? arms.length < 2 : arms.length !== 1) {
    throw new TypeError("Invalid result arms for " + handle.mode + ".");
  }
  return arms.map(({ mode, itemId }) => ({
    document: mode !== "folder" && mode !== "group" && mode !== "distinct",
    branch: mode !== "group" && mode !== "distinct",
    item: itemId ? (Array.isArray(itemId) ? "tuple" : "scalar") : "none",
  }));
}

export function indexPageSchema(
  prefix: string,
  handle: IndexHandle,
  names: readonly string[],
  scope: ObjectFields,
): {
  args: ObjectFields;
  type: AnyFieldDescriptor;
  armTypes?: readonly string[];
} {
  const enums = new Map<string, { domain: string; type: EnumDescriptor }>();

  function scalar(
    field: IndexField,
    required: boolean,
    defaultValue?: IndexParameter["default"],
  ): AnyFieldDescriptor {
    const options = {
      required,
      ...(defaultValue !== undefined && { defaultValue }),
    };
    if (field.enumValues) {
      const [first, ...others] = field.enumValues;
      if (!field.enumValues.length)
        throw new TypeError("An enum has no symbols.");
      const name =
        prefix + "Enum_" + field.type.slice(field.type.lastIndexOf("/") + 1);
      const domain = canonicalJson([
        field.type,
        field.codec,
        field.enumValues,
        field.enumOrder ?? null,
      ]);
      const existing = enums.get(name);
      if (existing && existing.domain !== domain) {
        throw new TypeError("Conflicting domains for " + name + ".");
      }
      const type =
        existing?.type ?? ph.enum(name, { values: [first, ...others] });
      enums.set(name, { domain, type });
      return ph.ref(type, options);
    }
    switch (field.type) {
      case "Boolean":
        return ph.Boolean(options);
      case "Int":
        return ph.Int(options);
      case "Float":
        return ph.Float(options);
      default:
        return ph.String(options);
    }
  }

  function parameter(field: IndexParameter): AnyFieldDescriptor {
    const required = field.required && !field.nullable;
    if (field.maxItems === undefined)
      return scalar(field, required, field.default);
    return ph.list(scalar(field, !field.nullable), {
      required,
      ...(field.default !== undefined && { defaultValue: field.default }),
    });
  }

  const keys = (optional: boolean) =>
    Object.fromEntries(
      handle.key.map((field, i) => [
        names[i],
        scalar(field, !optional && !(field.nullable && field.nulls !== "skip")),
      ]),
    );
  const request = requestFields(prefix, indexReadSignature(handle));
  const args: Record<string, AnyFieldDescriptor> = { ...scope, ...request };
  if (names.length > 0) {
    args.eq = input(prefix + "Eq", keys(false));
    args.prefix = input(prefix + "Prefix", keys(true));
    args.range = input(
      prefix + "Range",
      Object.fromEntries(
        handle.key.map((field, i) => [
          names[i],
          input(
            prefix + "Bounds_" + names[i],
            Object.fromEntries(
              ["gt", "gte", "lt", "lte"].map((op) => [
                op,
                scalar(field, false),
              ]),
            ),
          ),
        ]),
      ),
    );
  }
  const params = sorted(handle.parameters ?? {});
  if (params.length > 0) {
    args.params = input(
      prefix + "Params",
      Object.fromEntries(
        params.map(([name, field]) => [name, parameter(field)]),
      ),
      params.some(([, field]) => field.required && field.default === undefined),
    );
  }
  if (
    Object.keys(scope).some(
      (name) =>
        Object.hasOwn(controls, name) ||
        Object.hasOwn(request, name) ||
        ["eq", "prefix", "range", "params"].includes(name),
    )
  ) {
    throw new TypeError("A scope argument conflicts with an index control.");
  }
  Object.assign(args, controls);

  const fields: Record<string, AnyFieldDescriptor> = {};
  if (handle.kind === "spatial") fields.distance = ph.Float({ required: true });
  else if (handle.kind !== "ordered")
    fields.score = ph.Float({ required: true });
  if (handle.mode === "union") fields.arm = ph.Int({ required: true });
  if (names.length > 0) fields.key = output(prefix + "Key", keys(false));
  const values = sorted(handle.include);
  if (values.length > 0) {
    fields.value = output(
      prefix + "Value",
      Object.fromEntries(
        values.map(([name, field]) => [name, scalar(field, !field.nullable)]),
      ),
    );
  }
  const shapes = indexHitShapes(handle);
  const variants = new Map<string, ObjectDescriptor>();
  const unique = new Set(shapes.map((shape) => canonicalJson(shape)));
  const armTypes = shapes.map((shape) => {
    const id = canonicalJson(shape);
    const prior = variants.get(id);
    if (prior) return prior.name;
    const name = prefix + "Hit" + (unique.size > 1 ? "_" + variants.size : "");
    const text = ph.String({ required: true });
    const member = ph.object(name, {
      fields: {
        ...(shape.document && { documentId: text }),
        ...(shape.branch && { branch: text }),
        ...(shape.item !== "none" && {
          itemId:
            shape.item === "tuple" ? ph.list(text, { required: true }) : text,
        }),
        ...fields,
      },
    });
    variants.set(id, member);
    return name;
  });
  const [first, ...others] = variants.values();
  const hit = ph.ref(
    others.length
      ? ph.union(prefix + "Hit", { members: [first, ...others] })
      : first,
    { required: true },
  );
  return {
    args,
    ...(handle.mode === "union" && { armTypes }),
    type: output(prefix + "Page", {
      results: ph.list(hit, { required: true }),
      coverage: ph.ref(coverage, { required: true }),
      partial: ph.Boolean({ required: true }),
      nextCursor: ph.String(),
      ...(handle.kind === "hybrid" && { ranking: hybridRanking(prefix) }),
    }),
  };
}
