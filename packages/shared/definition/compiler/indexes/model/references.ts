import { ColumnNode, ReferenceNode, expressionBuilder } from "kysely";
import type { DefinitionPath } from "../../../../document-model/index.js";
import type { IndexField, IndexPath } from "../contract.js";
import { checkName, ModelIndexError, record } from "./error.js";
import { compileIndexExpression, type IndexExpression } from "./expressions.js";
import type { ModelList, ModelModuleSource } from "./plan.js";
import {
  type Location,
  type ModelSchema,
  schemaForModule,
  type Variant,
} from "./schema.js";

type Lexical = {
  readonly location: Location;
  readonly owner?: ModelList | Variant;
};

function restrictedBuilder() {
  const builder = expressionBuilder<Record<never, never>, never>();
  const fn = Object.assign(builder.fn.bind(undefined), {
    coalesce: builder.fn.coalesce.bind(builder.fn),
  });
  return Object.freeze(
    Object.assign(builder.bind(undefined), {
      and: builder.and.bind(builder),
      or: builder.or.bind(builder),
      not: builder.not.bind(builder),
      case: builder.case.bind(builder),
      val: builder.val.bind(builder),
      parens: builder.parens.bind(builder),
      fn: Object.freeze(fn),
    }),
  );
}

export class ModelReferences {
  readonly each: ModelList[] = [];
  private variant?: Variant;
  private readonly nodes = new Map<unknown, Lexical>();
  private readonly bindings = new Map<unknown, Lexical>();
  readonly doc: object;
  readonly eb: object = restrictedBuilder();
  constructor(readonly schema: ModelSchema) {
    this.doc = this.create(schema.locate([]));
  }
  private active(lexical: Lexical | undefined): Location {
    if (
      !lexical ||
      (lexical.owner &&
        lexical.owner !== this.variant &&
        !this.each.includes(lexical.owner as ModelList))
    ) {
      throw new ModelIndexError(
        "REFERENCE",
        "Expected a reference from this declaration and the active item binding.",
        lexical?.location.path,
      );
    }
    return lexical.location;
  }
  locate(input: unknown): Location {
    return this.active(this.bindings.get(input));
  }
  private create(location: Location, owner?: ModelList | Variant): object {
    const binding = { location, owner };
    const scalar = this.schema.isScalar(location.type);
    const target = Object.create(null) as Record<string, unknown>;
    if (scalar) {
      const node = ReferenceNode.create(
        ColumnNode.create("binding" + this.nodes.size),
      );
      this.nodes.set(node, binding);
      target.expressionType = undefined;
      target.toOperationNode = () => node;
    }
    const refuse = (): never => {
      throw new ModelIndexError(
        "REFERENCE",
        "A field reference cannot be spread, changed or converted to a JavaScript value.",
        location.path,
      );
    };
    const ref = new Proxy(Object.freeze(target), {
      ownKeys: refuse,
      set: refuse,
      get: (_, key) => {
        if (typeof key !== "string") return refuse();
        if (scalar && Object.hasOwn(target, key)) return target[key];
        this.active(binding);
        return this.create(
          this.schema.locate(
            [...location.path, key],
            location.alias,
            this.each,
            this.variant,
          ),
          owner,
        );
      },
    });
    this.bindings.set(ref, binding);
    return ref;
  }
  path(source: unknown, segment: unknown): object {
    if (typeof segment !== "string")
      throw new ModelIndexError(
        "PATH",
        "Use a schema field name for each path segment.",
      );
    this.locate(source);
    return Reflect.get(source as object, segment) as object;
  }
  withItem<T>(list: ModelList, visit: (item: object) => T): T {
    const alias = "item" + this.each.length;
    this.each.push(list);
    try {
      return visit(
        this.create(this.schema.locate(list.path, alias, this.each), list),
      );
    } finally {
      this.each.pop();
    }
  }
  withVariant<T>(
    path: IndexPath,
    name: string,
    visit: (member: object) => T,
  ): T {
    if (this.variant)
      throw new ModelIndexError(
        "REFERENCE",
        "A variant binding cannot escape its match.",
      );
    this.variant = { name, path };
    try {
      return visit(
        this.create(
          this.schema.locate(path, "doc", [], this.variant),
          this.variant,
        ),
      );
    } finally {
      this.variant = undefined;
    }
  }
  expression(
    input: unknown,
    path: DefinitionPath,
    expected?: IndexField,
  ): IndexExpression {
    if (
      this.bindings.has(input) &&
      !this.schema.isScalar(this.locate(input).type)
    ) {
      throw new ModelIndexError(
        "PATH",
        "A key or payload requires a scalar path or expression.",
        path,
      );
    }
    if (
      !input ||
      typeof input !== "object" ||
      !("toOperationNode" in input) ||
      typeof input.toOperationNode !== "function"
    ) {
      throw new ModelIndexError(
        "REFERENCE",
        "Supply a scalar reference or a Kysely expression from this callback.",
        path,
      );
    }
    try {
      return compileIndexExpression(
        (input as { toOperationNode(): unknown }).toOperationNode(),
        (_table, _name, node) =>
          this.schema.reference(this.active(this.nodes.get(node))),
        expected,
      );
    } catch (error) {
      if (error instanceof ModelIndexError && !error.path.length) {
        throw error.at(path);
      }
      throw error;
    }
  }
  expressions(
    input: unknown,
    path: DefinitionPath,
  ): Record<string, IndexExpression> {
    const options = record(input, path, undefined, "REFERENCE");
    if (!Object.keys(options).length)
      throw new ModelIndexError(
        "REFERENCE",
        "Expected at least one named expression.",
        path,
      );
    return Object.fromEntries(
      Object.entries(options).map(([key, value]) => {
        checkName(key, [...path, key]);
        return [key, this.expression(value, [...path, key])];
      }),
    );
  }
}

export function compileModelColumns(
  module: ModelModuleSource,
  callback?: (context: never) => unknown,
): Record<string, IndexExpression> {
  const schema = schemaForModule(module);
  const refs = new ModelReferences(schema);
  if (callback)
    return refs.expressions(callback({ doc: refs.doc, eb: refs.eb } as never), [
      "sources",
    ]);
  const root = schema.locate(["state", "global"]);
  const columns = Object.create(null) as Record<string, IndexExpression>;
  for (const [key, field] of Object.entries(schema.fields(root.type))) {
    if (!schema.isScalar(field)) continue;
    try {
      columns[key] = schema.reference(schema.locate([...root.path, key]));
    } catch (error) {
      if (
        !(error instanceof ModelIndexError) ||
        error.code !== "PH-DM-INDEX-CAPABILITY"
      )
        throw error;
    }
  }
  return columns;
}
