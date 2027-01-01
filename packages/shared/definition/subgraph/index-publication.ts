import {
  indexPublicationResult,
  indexReadSignature,
} from "../compiler/indexes/signature.js";
import type {
  SubgraphIndexBindingDefinition,
  SubgraphIndexLimit,
} from "../../document-model/index.js";
import {
  immutableIndexData,
  indexId,
  verifyIndexDigest,
  type IndexHandle,
} from "../compiler/indexes/contract.js";
import { isFieldDescriptor } from "../dsl/descriptor-registry.js";
import { ph } from "../dsl/field.js";
import {
  assertAuthoredName,
  snapshotDescriptorOptions,
  snapshotFieldMap,
} from "../dsl/field-options.js";
import type {
  AnyFieldDescriptor,
  ListDescriptor,
  ObjectDescriptor,
  ObjectFields,
} from "../dsl/types.js";
import { indexProjection } from "./index-projection.js";
import { indexPageSchema } from "./index-schema.js";
import type { SubgraphIndexBinding } from "./types.js";

type IndexEntry = {
  readonly parent?: ObjectDescriptor;
  readonly args?: ObjectFields;
  readonly type: AnyFieldDescriptor;
  readonly binding: SubgraphIndexBinding;
};

function requireBinding(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new TypeError(reason);
}

function scopeOf(handle: IndexHandle, value: unknown) {
  const slots = new Map<string, string>();
  const fields = new Map<string, AnyFieldDescriptor>();
  const add = (slot: string, argument: unknown, required: boolean) => {
    if (!required && argument === undefined) return;
    const name = assertAuthoredName(argument, ["scope", slot]);
    requireBinding(
      !slots.has(slot) && !fields.has(name),
      "Bind every container and argument once.",
    );
    slots.set(slot, name);
    fields.set(name, ph.String({ required }));
  };
  if (handle.access?.scope === "drive") {
    const scope = snapshotDescriptorOptions(
      value,
      ["drive", "folder", "sources"],
      ["scope"],
    );
    add("driveId", scope.drive, true);
    add("folderId", scope.folder, false);
    const sources = handle.access.sources ?? {};
    const aliases = Object.keys(sources).sort();
    const supplied = snapshotDescriptorOptions(
      scope.sources === undefined ? {} : scope.sources,
      aliases,
      ["scope", "sources"],
    );
    for (const alias of aliases) {
      const slot = sources[alias];
      const source = snapshotDescriptorOptions(
        supplied[alias],
        slot.folder ? ["drive", "folder"] : ["drive"],
        ["scope", "sources", alias],
      );
      add(slot.drive, source.drive, true);
      if (slot.folder) add(slot.folder, source.folder, false);
    }
  } else {
    requireBinding(
      value === undefined,
      "An unscoped plan cannot take a container mapping.",
    );
  }
  return {
    slots: Object.fromEntries(slots),
    fields: Object.fromEntries(fields),
  };
}

function scalarArgument(
  field: unknown,
  scalar: string,
  required?: boolean,
): asserts field is AnyFieldDescriptor {
  requireBinding(
    isFieldDescriptor(field) &&
      field.identity.kind === "scalar" &&
      field.identity.name === scalar &&
      (required === undefined || field.required === required),
    "The mapped argument must be a " + scalar + (required ? "!" : "") + ".",
  );
}

function listLimit(value: unknown, args: ObjectFields): SubgraphIndexLimit {
  const limit = snapshotDescriptorOptions(
    value,
    ["all", "argument", "max", "omitted", "null"],
    ["list", "limit"],
  );
  const max = limit.max;
  const valid = (n: unknown): n is number =>
    typeof n === "number" && Number.isInteger(n) && n >= 1;
  requireBinding(
    valid(max) && max <= 2147483647,
    "A list must have a positive Int bound.",
  );
  if ("all" in limit) {
    requireBinding(
      limit.all === true && Object.keys(limit).length === 2,
      "An exhaustive list takes only all and max.",
    );
    return { all: true, max };
  }
  const argument = assertAuthoredName(limit.argument, [
    "list",
    "limit",
    "argument",
  ]);
  const field = args[argument];
  scalarArgument(field, "Int");
  const fallback = field.presentation.default;
  const rule = (n: unknown) => n === "all" || (valid(n) && n <= max);
  requireBinding(
    !fallback.present || (valid(fallback.value) && fallback.value <= max),
    "The default limit is outside its bound.",
  );
  requireBinding(
    limit.null === undefined
      ? field.required
      : !field.required && rule(limit.null),
    "Specify exactly how a nullable limit handles null.",
  );
  requireBinding(
    limit.omitted === undefined
      ? field.required || fallback.present
      : !field.required && !fallback.present && rule(limit.omitted),
    "Specify how an optional limit without a default handles omission.",
  );
  return immutableIndexData(limit) as SubgraphIndexLimit;
}

function listSchema(
  handle: IndexHandle,
  field: Readonly<Record<string, unknown>>,
  scope: ObjectFields,
) {
  const args = snapshotFieldMap(field.args, ["args"]) as ObjectFields;
  requireBinding(
    isFieldDescriptor(field.type) && field.type.kind === "list",
    "A list mapping must declare a list type.",
  );
  const type = field.type as ListDescriptor;
  const list = snapshotDescriptorOptions(
    field.list,
    ["limit", "map"],
    ["list"],
  );
  const limit = listLimit(list.limit, args);
  const map = list.map;
  requireBinding(
    typeof map === "function" && map.constructor.name === "Function",
    "A list needs a synchronous map.",
  );
  const parameters = handle.parameters ?? {};
  const mapping = snapshotDescriptorOptions(
    field.arguments === undefined ? {} : field.arguments,
    ["branch", ...Object.keys(parameters).map((name) => "params." + name)],
    ["arguments"],
  );
  const bound = new Set<string>();
  const bind = (name: string) => {
    requireBinding(
      Object.hasOwn(args, name) && !bound.has(name),
      "Missing or duplicated argument " + name + ".",
    );
    bound.add(name);
    return args[name];
  };
  for (const [name, slot] of Object.entries(scope)) {
    const argument = bind(name);
    scalarArgument(argument, "String", slot.required);
    requireBinding(
      !argument.presentation.default.present,
      "A container must be supplied by the caller.",
    );
  }
  if ("argument" in limit) bind(limit.argument);
  for (const [path, name] of Object.entries(mapping)) {
    const argument = bind(assertAuthoredName(name, ["arguments", path]));
    if (path === "branch") {
      scalarArgument(argument, "String");
      continue;
    }
    const param = parameters[path.slice(7)];
    const item =
      param.maxItems !== undefined
        ? (argument as ListDescriptor).item
        : argument;
    requireBinding(
      (param.maxItems !== undefined) === (argument.kind === "list"),
      "Invalid list parameter mapping.",
    );
    scalarArgument(
      item,
      ["Int", "Float", "Boolean"].includes(param.type) ? param.type : "String",
    );
    requireBinding(
      !param.required || param.default !== undefined || argument.required,
      "A required parameter needs a required argument.",
    );
  }
  for (const [name, param] of Object.entries(parameters)) {
    requireBinding(
      !param.required ||
        param.default !== undefined ||
        Object.hasOwn(mapping, "params." + name),
      "Missing parameter " + name + ".",
    );
  }
  requireBinding(
    Object.keys(args).length === bound.size,
    "Each argument must have a single mapping.",
  );
  return {
    type,
    args,
    list: {
      limit,
      ...indexProjection(handle, type.item, map as (hit: unknown) => unknown),
    },
    arguments: immutableIndexData(mapping) as Readonly<Record<string, string>>,
  };
}

function constantType(value: unknown) {
  if (typeof value === "boolean") return ph.Boolean({ required: true });
  if (typeof value === "string") return ph.String({ required: true });
  requireBinding(
    typeof value === "number" && Number.isFinite(value),
    "Only literal metadata may be public.",
  );
  return Number.isInteger(value) && value >= -2147483648 && value <= 2147483647
    ? ph.Int({ required: true })
    : ph.Float({ required: true });
}

function dataField(
  container: string,
  parent: ObjectDescriptor,
  fieldName: string,
  value: unknown,
  scopeDefault: unknown,
): IndexEntry {
  const typeName = parent.name;
  const field = snapshotDescriptorOptions(
    value,
    [
      "public",
      "constant",
      "index",
      "scope",
      "audience",
      "keyNames",
      "args",
      "type",
      "list",
      "arguments",
    ],
    ["fields", fieldName],
  );
  if ("public" in field || "constant" in field) {
    requireBinding(
      field.public === true && Object.keys(field).length === 2,
      "Public metadata requires exactly public and constant.",
    );
    const type = constantType(field.constant);
    const constant = field.constant as string | number | boolean;
    return {
      parent,
      type,
      binding: {
        definition: {
          role: "constant",
          typeName,
          fieldName,
          container,
          constant,
        },
      },
    };
  }
  requireBinding(
    verifyIndexDigest(field.index),
    "Use a checked index handle with its original digest.",
  );
  const handle = immutableIndexData(field.index as IndexHandle);
  requireBinding(
    Object.is(handle.formatVersion, 1) && handle.scope === "global",
    "Only supported global plans may be published.",
  );
  requireBinding(
    field.list === undefined ||
      (handle.kind === "ordered" && !indexReadSignature(handle).cut),
    "Publish search or historical inputs through a typed page.",
  );
  const plan =
    handle.source === "package"
      ? ([handle.packageName ?? null, handle.name] as const)
      : indexId(handle);
  const scope = scopeOf(
    handle,
    field.scope === undefined ? scopeDefault : field.scope,
  );
  const keyNames =
    field.keyNames === undefined
      ? handle.key.map((key, i) =>
          handle.source === "model" ? "k" + i : key.name,
        )
      : immutableIndexData(field.keyNames);
  requireBinding(
    Array.isArray(keyNames) &&
      keyNames.length === handle.key.length &&
      new Set(keyNames).size === keyNames.length,
    "Choose one distinct name for each key component.",
  );
  for (const key of keyNames)
    assertAuthoredName(key, ["fields", fieldName, "keyNames"]);
  const audience = field.audience;
  requireBinding(
    audience === undefined ||
      (typeof audience === "string" && audience.trim().length > 0),
    "A publication audience must name a host policy.",
  );
  const common = {
    container,
    typeName,
    fieldName,
    role: "data" as const,
    plan,
    planDigest: handle.planDigest,
    scope: scope.slots,
    keyNames: keyNames as readonly string[],
    ...(audience !== undefined && { audience }),
    result: indexPublicationResult(handle),
  };
  if (field.list !== undefined) {
    const {
      type,
      args,
      list,
      arguments: argumentMap,
    } = listSchema(handle, field, scope.fields);
    return {
      parent,
      args,
      type,
      binding: {
        definition: { ...common, list, arguments: argumentMap },
        handle,
        row: type.item,
      },
    };
  }
  requireBinding(
    field.args === undefined &&
      field.type === undefined &&
      field.arguments === undefined,
    "Custom arguments or output need a checked list mapping.",
  );
  const { args, type, armTypes } = indexPageSchema(
    typeName + "_" + fieldName + "_",
    handle,
    keyNames,
    scope.fields,
  );
  return {
    parent,
    args,
    type,
    binding: {
      definition: {
        ...common,
        ...(armTypes && { armTypes }),
        arguments: Object.fromEntries(
          Object.keys(args).map((name) => [name, name]),
        ),
      },
      handle,
    },
  };
}

export function indexEntries(
  name: unknown,
  spec: unknown,
): readonly IndexEntry[] {
  const container = assertAuthoredName(name, ["name"]);
  const config = snapshotDescriptorOptions(
    spec,
    ["typeName", "scope", "fields"],
    ["spec"],
  );
  const typeName = assertAuthoredName(config.typeName, ["typeName"]);
  const fields = snapshotFieldMap(config.fields, ["fields"]);
  const names = Object.keys(fields).sort();
  requireBinding(names.length > 0, "An index container must have fields.");
  const parent = ph.object(typeName, { fields: {} });
  const definition: SubgraphIndexBindingDefinition = {
    role: "container",
    container,
    typeName: "Query",
    fieldName: container,
  };
  const entries: IndexEntry[] = [
    { type: ph.ref(parent, { required: true }), binding: { definition } },
    ...names.map((field) =>
      dataField(container, parent, field, fields[field], config.scope),
    ),
  ];
  return entries.map((entry) => ({
    ...entry,
    binding: Object.freeze({
      ...entry.binding,
      definition: immutableIndexData(entry.binding.definition),
    }),
  }));
}
