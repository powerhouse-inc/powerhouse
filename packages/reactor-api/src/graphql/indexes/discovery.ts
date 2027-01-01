import { filterSchema, pruneSchema } from "@graphql-tools/utils";
import { IndexQueryError } from "document-model";
import {
  getArgumentValues,
  getOperationAST,
  getVariableValues,
  isInterfaceType,
  isObjectType,
  isRequiredArgument,
  separateOperations,
  type ASTNode,
  type FieldNode,
  type GraphQLField,
  type DocumentNode,
  type GraphQLError,
  type GraphQLSchema,
  Kind,
  TypeInfo,
  validate,
  visit,
  visitWithTypeInfo,
} from "graphql";
import type { IndexPublication } from "./request.js";
import { graphIndexError } from "./errors.js";
import type { IndexRequest } from "./request.js";

export type Admission = {
  readonly hidden: ReadonlySet<string>;
  readonly admitted: ReadonlySet<string>;
  readonly computed: ReadonlySet<string>;
};

export async function discovery(
  publications: readonly IndexPublication[],
  request: IndexRequest,
): Promise<Admission> {
  const hidden = new Set<string>();
  const admitted = new Set<string>();
  for (const publication of publications) {
    const containers = new Set<string>();
    for (const [coordinate, binding] of publication.bindings) {
      if (binding.definition.role === "container") continue;
      if (await request.accepts({ publication, coordinate, binding })) {
        admitted.add(coordinate);
        containers.add(binding.definition.container);
      } else hidden.add(coordinate);
    }
    for (const [coordinate, binding] of publication.bindings) {
      if (binding.definition.role !== "container") continue;
      (containers.has(binding.definition.container) ? admitted : hidden).add(
        coordinate,
      );
    }
  }
  return {
    hidden,
    admitted,
    computed: new Set(publications.flatMap((p) => p.computed)),
  };
}

// Published schemas are replaced on recomposition. Keep just the last shape
// for each one. Discovery and release still evaluate every caller's grants.
const views = new WeakMap<
  GraphQLSchema,
  { hidden: ReadonlySet<string>; view: GraphQLSchema }
>();

export function schemaFor(schema: GraphQLSchema, hidden: ReadonlySet<string>) {
  const previous = views.get(schema);
  if (
    previous &&
    previous.hidden.size === hidden.size &&
    [...hidden].every((field) => previous.hidden.has(field))
  )
    return previous.view;
  const view = filteredSchema(schema, hidden);
  views.set(schema, { hidden: new Set(hidden), view });
  return view;
}

function filteredSchema(schema: GraphQLSchema, hidden: ReadonlySet<string>) {
  const exposed = (type: string, name: string) =>
    !hidden.has(type + "." + name) && !["_service", "_entities"].includes(name);
  return pruneSchema(
    filterSchema({
      schema,
      rootFieldFilter: exposed,
      objectFieldFilter: exposed,
    }),
  );
}

export function subscriptionSchema(
  schema: GraphQLSchema,
  publications: readonly IndexPublication[],
) {
  if (!publications.length) return schema;
  return filteredSchema(
    schema,
    new Set(publications.flatMap((p) => [...p.bindings.keys()])),
  );
}

export type MountedSubgraph = {
  readonly pending: boolean;
  readonly publication?: IndexPublication;
  readonly schema: GraphQLSchema;
};

// A missing container also hides its descendants from TypeInfo. Check the
// selected fields and fragment bodies, without executing or exposing the SDL.
function checkSelections(
  document: DocumentNode,
  unresolved: ReadonlyMap<FieldNode, string | undefined>,
  candidates: readonly MountedSubgraph[],
  hidden: ReadonlySet<string>,
) {
  const missing = new Set(unresolved.keys());
  for (const { schema } of candidates) {
    const info = new TypeInfo(schemaFor(schema, hidden));
    visit(
      document,
      visitWithTypeInfo(info, {
        Field(node) {
          if (!missing.has(node) || !info.getFieldDef()) return;
          const path = unresolved.get(node);
          if (
            !path ||
            path === info.getParentType()?.name + "." + node.name.value
          )
            missing.delete(node);
        },
      }),
    );
  }
  if (missing.size) throw new IndexQueryError("INDEX_DENIED");
}

function definesField(schema: GraphQLSchema, path: string) {
  const [parent, field] = path.split(".");
  const type = schema.getType(parent);
  return (
    (isObjectType(type) || isInterfaceType(type)) &&
    Object.hasOwn(type.getFields(), field)
  );
}

export async function checkPendingRead(
  request: IndexRequest,
  document: DocumentNode,
  {
    fields,
    selected,
    previouslyHidden,
  }: {
    previouslyHidden: ReadonlySet<string>;
    fields: ReadonlyMap<FieldNode, string | undefined>;
    selected: ReadonlySet<string>;
  },
  mounted: () => readonly MountedSubgraph[],
) {
  const missing = new Set<string>();
  for (const path of fields.values()) if (path) missing.add(path);
  const paths = new Set([...selected, ...missing]);
  const owners = () =>
    mounted().filter(({ publication, schema }) =>
      [...paths].some(
        (path) =>
          publication?.bindings.has(path) ||
          (missing.has(path) && definesField(schema, path)),
      ),
    );
  // A mixed request can lose an existing field while a sibling is loading.
  let candidates = owners();
  request.beforeRelease(async () => {
    const required = new Set(selected);
    // A new ordinary field can share a request with a pending managed
    // field. It must resolve against a live schema, never a hidden binding.
    for (const path of missing) {
      const owners = candidates.filter((m) =>
        m.publication?.bindings.has(path),
      );
      if (owners.some((m) => m.pending)) required.add(path);
      else if (owners.length || previouslyHidden.has(path))
        throw new IndexQueryError("INDEX_DENIED");
    }
    if (
      ![...required].some((path) =>
        candidates.some((m) => m.pending && m.publication?.bindings.has(path)),
      )
    )
      throw new IndexQueryError("INDEX_DENIED");
    const { admitted, hidden } = await discovery(
      candidates.flatMap((c) => (c.publication ? [c.publication] : [])),
      request,
    );
    for (const path of required)
      if (!admitted.has(path) || hidden.has(path))
        throw new IndexQueryError("INDEX_DENIED");
    checkSelections(document, fields, candidates, hidden);
  });
  // One more edit may have landed while admission was waiting. Recheck the
  // replacement once, without retrying any resolver or dispatching a read.
  for (let attempt = 0; attempt < 2; attempt++) {
    await request.release();
    const current = owners();
    if (
      current.length === candidates.length &&
      current.every(
        (entry, i) =>
          entry.publication === candidates[i].publication &&
          entry.schema === candidates[i].schema,
      )
    )
      return;
    candidates = current;
  }
  throw new IndexQueryError("INDEX_UNAVAILABLE");
}

export function validateRequest(
  schema: GraphQLSchema,
  document: DocumentNode,
  operationName: string | undefined,
  variables: Record<string, unknown>,
  admission: Admission,
  maxFields: number,
  managed: boolean,
) {
  if (!schema.getQueryType()) throw new IndexQueryError("INDEX_DENIED");
  const info = new TypeInfo(schema);
  const managedInputs = new Set<ASTNode>();
  const argumentsOf = new Map<FieldNode, GraphQLField<unknown, unknown>>();
  const selected = new Set<string>();
  const managedVariables = new Set<string>();
  const definitions = new Set<ASTNode>();
  let count = 0;
  let introspection = false;
  const ordinary = new Set<string>();
  const unresolved = new Map<FieldNode, string | undefined>();
  visit(
    document,
    visitWithTypeInfo(info, {
      Field(node) {
        const parent = info.getParentType();
        const field = info.getFieldDef();
        if (!field) {
          unresolved.set(
            node,
            parent ? parent.name + "." + node.name.value : undefined,
          );
          return;
        }
        if (!parent) return;
        if (node.name.value === "__schema" || node.name.value === "__type")
          introspection = true;
        const path = parent.name + "." + node.name.value;
        const transport = [
          "Query.queryIndex",
          "Query.inspectIndexes",
          "Query.explainIndex",
          "Subscription.subscribeIndex",
          "Mutation.combineIndexBarriers",
        ].includes(path);
        if (!transport && !admission.admitted.has(path)) {
          if (
            (parent === schema.getQueryType() ||
              admission.computed.has(path)) &&
            !node.name.value.startsWith("__")
          )
            ordinary.add(path);
          return;
        }
        if (!transport) selected.add(path);
        argumentsOf.set(node, field);
        if (transport || parent.name !== "Query") count++;
        if (
          field.args.some(
            (arg) =>
              isRequiredArgument(arg) &&
              !node.arguments?.some(({ name }) => name.value === arg.name),
          )
        )
          managedInputs.add(node);
        for (const argument of node.arguments ?? []) {
          visit(argument, {
            enter(input) {
              managedInputs.add(input);
              if (input.kind === Kind.VARIABLE)
                managedVariables.add(input.name.value);
            },
          });
        }
      },
      VariableDefinition(node) {
        definitions.add(node);
      },
    }),
  );
  if (managed && unresolved.size && [...unresolved.values()].some(Boolean))
    return {
      unresolved: {
        fields: unresolved,
        selected,
        previouslyHidden: admission.hidden,
      },
    };
  if (count > maxFields) throw new IndexQueryError("INDEX_LIMIT");
  for (const node of definitions) {
    if (
      node.kind === Kind.VARIABLE_DEFINITION &&
      managedVariables.has(node.variable.name.value)
    ) {
      visit(node, {
        enter(child) {
          managedInputs.add(child);
        },
      });
    }
  }
  const normalize = (error: GraphQLError) => {
    if (error.nodes?.some((node) => managedInputs.has(node))) {
      return graphIndexError(new IndexQueryError("INDEX_INVALID_QUERY"));
    }
    return error;
  };
  const errors = validate(schema, document);
  if (errors.length) return { errors: errors.map(normalize), introspection };
  const operation = getOperationAST(document, operationName);
  if (operation) {
    const result = getVariableValues(
      schema,
      operation.variableDefinitions ?? [],
      variables,
      { maxErrors: 50 },
    );
    if (result.errors?.length)
      return { errors: result.errors.map(normalize), introspection };
    // An optional variable may supply an argument with a non-null default.
    // GraphQL catches an explicit null here, after coercing the variables.
    const selected = separateOperations(document)[operation.name?.value ?? ""];
    visit(selected, {
      Field(node) {
        const field = argumentsOf.get(node);
        if (!field) return;
        try {
          getArgumentValues(field, node, result.coerced);
        } catch {
          throw new IndexQueryError("INDEX_INVALID_QUERY");
        }
      },
    });
  }
  return {
    introspection,
    selected,
    selectsIndexes: argumentsOf.size > 0,
    pure: ordinary.size === 0 && count > 0,
  };
}

export function introspectionOnly(
  schema: GraphQLSchema,
  document: DocumentNode,
) {
  const info = new TypeInfo(schema);
  return visit(
    document,
    visitWithTypeInfo(info, {
      Field(node) {
        if (
          info.getParentType() === schema.getQueryType() &&
          !node.name.value.startsWith("__")
        ) {
          return null;
        }
      },
    }),
  );
}
