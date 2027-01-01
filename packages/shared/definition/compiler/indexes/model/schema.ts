import type {
  DocumentModelSpecificationDefinition,
  NamedGraphQLTypeDefinition,
  TypeReferenceDefinition,
} from "../../../../document-model/index.js";
import { canonicalJson } from "../../../kernel/primitives.js";
import type { IndexField, IndexPath } from "../contract.js";
import type { IndexReference } from "./expressions.js";
import { ModelIndexError } from "./error.js";
import { enumField, scalarField } from "./fields.js";
import type {
  ModelBinding,
  ModelList,
  ModelModuleSource,
  SelectorRecord,
  SelectorShape,
  SelectorSignature,
} from "./plan.js";

type Field = TypeReferenceDefinition;
function similarName(a: string, b: string): boolean {
  if (a.length > b.length) return similarName(b, a);
  if (b.length - a.length > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length !== b.length) return a.slice(i) === b.slice(i + 1);
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] &&
      a[i + 1] === b[i] &&
      a.slice(i + 2) === b.slice(i + 2))
  );
}

function unknownField(
  type: Field,
  fields: Readonly<Record<string, Field>>,
  path: IndexPath,
): never {
  const received = path[path.length - 1];
  if (type.kind === "list")
    throw new ModelIndexError(
      "PATH",
      "An unbound list has no item fields.",
      path,
      [],
      {
        received,
        expected: "A field on the bound list item",
        repair:
          "Bind the list with index.each and read this field inside its callback.",
      },
    );
  const names = Object.keys(fields).sort();
  const close = names.filter((name) => similarName(name, received));
  const suggestion = close.length === 1 ? close[0] : undefined;
  const other = names.filter((name) => name !== suggestion);
  const alternatives =
    other.length === 1
      ? ` The other field is ${other[0]}.`
      : other.length > 1
        ? ` The other fields are ${other.slice(0, -1).join(", ")} and ${other.at(-1)}.`
        : "";
  const repair = suggestion
    ? `Use ${suggestion}.${alternatives}`
    : names.length
      ? `Choose a field of ${type.name} from ${names.join(", ")}.`
      : `Use the ${type.name} value directly without a nested field.`;
  throw new ModelIndexError(
    "PATH",
    `${type.name} has no field named ${received}.`,
    path,
    [],
    {
      received,
      expected:
        suggestion && fields[suggestion].kind === "scalar"
          ? `A scalar field of ${type.name}`
          : `A field of ${type.name}`,
      repair,
    },
  );
}

const named = (name: string): Field => ({
  kind: "named",
  name,
  required: true,
});
const scalar = (name: string) =>
  ({ kind: "scalar", name, required: true }) as const;
const header = {
  id: scalar("PHID"),
  name: scalar("String"),
  branch: scalar("String"),
  documentType: scalar("String"),
  slug: scalar("String"),
  createdAtUtcIso: scalar("DateTime"),
};

const documentFields = { version: scalar("Int") };
export function platformInput(path: IndexPath) {
  const isHeader = path[0] === "header";
  if (!isHeader && !(path[0] === "state" && path[1] === "document")) return;
  const name = isHeader ? "$header" : "$document";
  const descriptors = isHeader ? header : documentFields;
  const fields = Object.fromEntries(
    Object.entries(descriptors).map(([key, type]) => [
      key,
      { kind: "scalar", field: scalarField(type.name) } as const,
    ]),
  );
  const key = path[isHeader ? 1 : 2];
  const shape: SelectorShape = key
    ? fields[key]
    : { kind: "object", nullable: false, name };
  if (key && !Object.hasOwn(fields, key))
    throw new ModelIndexError("ACCESS", "Unapproved metadata field.", path);
  return { name, shape, fields };
}

export function schemaForModule(module: ModelModuleSource): ModelSchema {
  const documentType = module.documentModel.global.id;
  const definition = module.definition;
  const matching = definition?.specifications.filter(
    (spec) => spec.version === module.version,
  );
  if (
    !documentType ||
    definition?.model.documentType !== documentType ||
    matching?.length !== 1
  ) {
    throw new ModelIndexError(
      "SOURCE",
      "The model, version and specification must agree.",
    );
  }
  return new ModelSchema(documentType, matching[0]);
}

export function startsWith(path: IndexPath, root: IndexPath) {
  return (
    path.length >= root.length &&
    root.every((segment, i) => segment === path[i])
  );
}

export type Variant = { readonly path: IndexPath; readonly name: string };
export type Location = ModelBinding & { readonly type: Field };

export class ModelSchema {
  readonly version: number;
  readonly types: Map<string, NamedGraphQLTypeDefinition>;
  private readonly platform: ReadonlyMap<
    string,
    Readonly<Record<string, Field>>
  >;
  constructor(
    readonly documentType: string,
    spec: DocumentModelSpecificationDefinition,
  ) {
    this.version = spec.version;
    this.types = new Map(spec.types.map((type) => [type.name, type]));
    const scopes: Record<string, Field> = {
      document: named("$document"),
      global: spec.state.global.root,
    };
    if (spec.state.local.root) scopes.local = spec.state.local.root;
    this.platform = new Map([
      ["$header", header],
      ["$document", documentFields],
      ["$state", scopes],
      ["$doc", { header: named("$header"), state: named("$state") }],
    ]);
  }
  private readonly enumDomains = new Map<string, readonly string[]>();
  declareEnum(name: string, values: readonly string[]) {
    const type = this.types.get(name);
    const existing = this.enumDomains.get(name);
    if (
      (type &&
        (type.kind !== "enum" ||
          canonicalJson(type.values.map((value) => value.name).sort()) !==
            canonicalJson(values))) ||
      (existing && canonicalJson(existing) !== canonicalJson(values))
    ) {
      throw new ModelIndexError(
        "SOURCE",
        "Conflicting enum definitions for " + name + ".",
      );
    }
    this.enumDomains.set(name, values);
  }
  private type(name: string) {
    const found = this.types.get(name);
    if (!found || found.kind === "input")
      throw new ModelIndexError("PATH", `Unknown output type ${name}.`);
    return found;
  }
  variants(field: Field): readonly string[] {
    if (field.kind !== "named" || this.platform.has(field.name)) return [];
    const type = this.type(field.name);
    if (type.kind === "union") return [...type.members].sort();
    if (type.kind === "interface")
      return [...this.types.values()]
        .filter((t) => t.kind === "object" && t.implements?.includes(type.name))
        .map((t) => t.name)
        .sort();
    return [];
  }
  fields(field: Field): Readonly<Record<string, Field>> {
    if (field.kind !== "named") return {};
    const platform = this.platform.get(field.name);
    if (platform) return platform;
    const type = this.type(field.name);
    if (type.kind === "enum") return {};
    if (type.kind === "union") {
      const variants = type.members.map((name) => this.fields(named(name)));
      return Object.fromEntries(
        Object.entries(variants[0]).filter(([name, first]) =>
          variants.every(
            (members) =>
              Object.hasOwn(members, name) &&
              canonicalJson(members[name]) === canonicalJson(first),
          ),
        ),
      );
    }
    return Object.fromEntries(
      type.fields.map((member) => [member.name, member.type]),
    );
  }
  isScalar(field: Field): boolean {
    return (
      field.kind === "scalar" ||
      (field.kind === "named" && this.types.get(field.name)?.kind === "enum")
    );
  }
  field(type: Field, nullable = !type.required): IndexField {
    if (type.kind === "scalar") return scalarField(type.name, nullable);
    if (type.kind === "named") {
      const domain = this.types.get(type.name);
      if (domain?.kind === "enum")
        return enumField(
          `${this.documentType}@${this.version}/${domain.name}`,
          domain.values.map((value) => value.name),
          nullable,
        );
    }
    throw new ModelIndexError(
      "PATH",
      "A scalar path is required. Bind lists with index.each.",
    );
  }
  locate(
    path: IndexPath,
    alias = "doc",
    each: readonly ModelList[] = [],
    variant?: Variant,
  ): Location {
    if (path.length > 96)
      throw new ModelIndexError("LIMIT", "Path is too deep.", path);
    let type = named("$doc");
    const optional: number[] = [];
    const list = alias === "doc" ? undefined : each[Number(alias.slice(4))];
    if (
      alias !== "doc" &&
      (!/^item(0|[1-9][0-9]*)$/.test(alias) ||
        !list ||
        !startsWith(path, list.path))
    ) {
      throw new ModelIndexError(
        "REFERENCE",
        "The item does not belong to the current list.",
        path,
      );
    }
    const parents = new Set<ModelList>();
    for (let current = list; current;) {
      if (parents.has(current))
        throw new ModelIndexError(
          "REFERENCE",
          "List bindings cannot form a cycle.",
          path,
        );
      parents.add(current);
      current =
        current.alias === "doc"
          ? undefined
          : each[Number(current.alias.slice(4))];
    }
    for (const [i, segment] of path.entries()) {
      const fields = this.fields(type);
      if (!Object.hasOwn(fields, segment))
        unknownField(type, fields, path.slice(0, i + 1));
      type = fields[segment];
      if (!type.required) optional.push(i);
      for (const binding of parents) {
        if (binding.path.length === i + 1 && startsWith(path, binding.path)) {
          if (type.kind !== "list")
            throw new ModelIndexError(
              "PATH",
              "The bound path is no longer a list.",
              path,
            );
          type = type.item;
          optional.length = 0;
        }
      }
      if (
        variant &&
        variant.path.length === i + 1 &&
        startsWith(path, variant.path)
      ) {
        if (!this.variants(type).includes(variant.name))
          throw new ModelIndexError("PATH", "Unknown type variant.", path);
        type = named(variant.name);
        optional.length = 0;
      }
    }
    return { path, alias, type, optional };
  }
  reference(location: Location): IndexReference {
    const { type, path, alias, optional } = location;
    return {
      kind: "reference",
      path,
      alias,
      optional,
      field: this.field(type, optional.length > 0),
    };
  }
  list(location: Location): ModelList {
    const { path, alias, type, optional } = location;
    if (type.kind !== "list")
      throw new ModelIndexError("PATH", "index.each requires a list.", path);
    return { path, alias, optional, nullableItems: !type.item.required };
  }
  signature(paths: readonly IndexPath[]): SelectorSignature {
    const types = Object.create(null) as Record<string, SelectorRecord>;
    const reachable = new Set<string>();
    const shape = (type: Field): SelectorShape => {
      if (type.kind === "list")
        return {
          kind: "list",
          nullable: !type.required,
          item: shape(type.item),
        };
      if (
        type.kind === "scalar" &&
        (type.name === "Unknown" || type.name === "JSONObject")
      )
        return { kind: "opaque", nullable: !type.required };
      if (this.isScalar(type))
        return { kind: "scalar", field: this.field(type) };
      const name = type.name;
      if (!reachable.has(name)) {
        reachable.add(name);
        const variants = this.variants(type);
        if (variants.length) {
          types[name] = { variants };
          for (const member of variants) shape(named(member));
        } else {
          types[name] = {
            fields: Object.fromEntries(
              Object.entries(this.fields(type)).map(([key, field]) => [
                key,
                shape(field),
              ]),
            ),
          };
        }
      }
      return { kind: "object", nullable: !type.required, name };
    };
    const bindings = paths.map((path) => {
      const { alias, optional, type } = this.locate(path);
      return { path, alias, optional, shape: shape(type) };
    });
    return { bindings, types };
  }
}
