/** Which types of a schema only ever resolve while a mutation runs. */
import { type DocumentNode, Kind, type TypeNode } from "graphql";

const namedType = (type: TypeNode): string =>
  type.kind === Kind.NAMED_TYPE ? type.name.value : namedType(type.type);

/**
 * `Mutation` and the types only a mutation's result reaches. A query or a
 * subscription never resolves their fields, so they may write. A type a
 * query, a subscription or a federation entity lookup (`@key`) reaches is
 * left out, as is every type an interface or union it reaches may be.
 */
export function mutationOnlyTypes(document: DocumentNode): ReadonlySet<string> {
  const edges = new Map<string, Set<string>>();
  const edge = (from: string, to: string) => {
    let targets = edges.get(from);
    if (targets === undefined) edges.set(from, (targets = new Set()));
    targets.add(to);
  };
  const entities: string[] = [];
  for (const definition of document.definitions) {
    switch (definition.kind) {
      case Kind.OBJECT_TYPE_DEFINITION:
      case Kind.INTERFACE_TYPE_DEFINITION: {
        const name = definition.name.value;
        for (const field of definition.fields ?? [])
          edge(name, namedType(field.type));
        // An abstract type may resolve to any of its implementations.
        for (const implemented of definition.interfaces ?? []) {
          edge(implemented.name.value, name);
        }
        if (
          (definition.directives ?? []).some(
            (directive) => directive.name.value === "key",
          )
        ) {
          entities.push(name);
        }
        break;
      }
      case Kind.UNION_TYPE_DEFINITION:
        for (const member of definition.types ?? []) {
          edge(definition.name.value, member.name.value);
        }
        break;
      default:
        break;
    }
  }
  const reach = (roots: readonly string[]) => {
    const seen = new Set<string>();
    const pending = [...roots];
    for (let name = pending.pop(); name !== undefined; name = pending.pop()) {
      if (seen.has(name)) continue;
      seen.add(name);
      pending.push(...(edges.get(name) ?? []));
    }
    return seen;
  };
  const read = reach(["Query", "Subscription", ...entities]);
  return new Set(
    [...reach(["Mutation"])].filter(
      (name) => !read.has(name) && edges.has(name),
    ),
  );
}
