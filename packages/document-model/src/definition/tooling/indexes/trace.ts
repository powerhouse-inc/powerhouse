import {
  validateModelIndex,
  type ModelIndexPlan,
  type ModelIndexSelector,
  type PackagePlan,
} from "@powerhousedao/shared/definition/internal";
import type { DefinitionPath } from "@powerhousedao/shared/document-model";
import type { IndexTrace } from "./types.js";

type Expression = NonNullable<ModelIndexPlan["expressions"]>[number];
type Field = IndexTrace["fields"][number];
type Operator = Field["via"][number];

export function describeSelector(selector: ModelIndexSelector) {
  const { signature: _, ...evidence } = selector;
  return evidence;
}

export function dependencyTrace(
  plan: ModelIndexPlan | PackagePlan,
): IndexTrace {
  const fields: Field[] = [];
  const barriers = new Set<string>();
  const selectors: IndexTrace["selectors"][number][] = [];
  if (plan.scope === "local")
    barriers.add("Local state must remain on the owning device.");
  if (plan.access?.scope === "drive")
    barriers.add("Check container membership and access before reducing rows.");

  function expression(
    target: DefinitionPath,
    node: Expression,
    via: readonly Operator[] = [],
    alias?: string,
  ) {
    if (node.kind === "operation") {
      node.args.forEach((child, argument) => {
        const step: Operator = {
          name: node.op,
          version: node.version,
          argument,
          ...(node.timeZoneDatabase && {
            timeZoneDatabase: node.timeZoneDatabase,
          }),
          ...(node.op === "case" && {
            role:
              argument === node.args.length - 1
                ? "else"
                : argument % 2
                  ? "then"
                  : "when",
          }),
        };
        expression(target, child, [...via, step], alias);
      });
      return;
    }
    const codec = node.field.codec;
    if (node.kind === "literal") {
      fields.push({ target, via, codec, literal: true });
      return;
    }
    if (
      "amount" in node &&
      node.amount &&
      typeof node.amount === "object" &&
      "version" in node.amount &&
      typeof node.amount.version === "number"
    )
      via = [
        ...via,
        { name: "amount", version: node.amount.version, argument: 0 },
      ];
    fields.push({
      target,
      via,
      codec,
      alias: alias ?? node.alias,
      path: node.path,
      ...(alias && node.alias !== "doc" && { binding: node.alias }),
    });
  }

  function model(input: ModelIndexPlan, prefix: DefinitionPath, alias: string) {
    input.each?.forEach(({ path }, i) =>
      fields.push({ target: [...prefix, "each", i], alias, path, via: [] }),
    );
    input.id?.forEach((item, i) =>
      expression([...prefix, "id", i], item, [], alias),
    );
    input.where?.forEach((item, i) =>
      expression([...prefix, "where", i], item, [], alias),
    );
    input.expressions?.forEach((item, i) =>
      expression([...prefix, "key", i], item, [], alias),
    );
    for (const [name, item] of Object.entries(input.values ?? {}))
      expression([...prefix, "include", name], item, [], alias);
    if (input.match) {
      fields.push({
        target: [...prefix, "match"],
        alias,
        path: [...input.match.path, "__typename"],
        via: [],
      });
      for (const [name, items] of Object.entries(input.match.arms))
        items?.forEach((item, i) =>
          expression([...prefix, "match", name, "key", i], item, [], alias),
        );
    }
    const selector = input.selector;
    if (!selector) return;
    selectors.push({ alias, ...describeSelector(selector) });
    barriers.add("Run the checked selector in its isolated runtime.");
    const inputs = Object.keys(selector.inputs ?? {}).sort();
    selector.signature.bindings.forEach(({ path, shape }, i) => {
      fields.push({
        target: [
          ...prefix,
          "select",
          selector.inputs ? "inputs" : "reads",
          inputs[i] ?? i,
        ],
        alias,
        path,
        via: [],
        ...(shape.kind === "scalar" && { codec: shape.field.codec }),
      });
    });
  }

  function query(input: PackagePlan["query"], prefix: DefinitionPath) {
    if (input.kind !== "select") {
      input.arms.forEach((child, i) => query(child, [...prefix, "arms", i]));
      return;
    }
    if (input.derived) query(input.derived, [...prefix, "derived"]);
    input.joins.forEach(({ on }, i) =>
      expression([...prefix, "joins", i, "on"], on),
    );
    if (input.where) expression([...prefix, "where"], input.where);
    input.exists.forEach((child, i) => query(child, [...prefix, "exists", i]));
    input.groupBy.forEach((item, i) =>
      expression([...prefix, "groupBy", i], item),
    );
    input.aggregates.forEach(({ fn, input, tuple }, i) => {
      const path = [...prefix, "aggregates", i];
      if (input)
        expression(path, input, [{ name: fn, version: 1, argument: 0 }]);
      tuple?.forEach((item, argument) =>
        expression(path, item, [{ name: fn, version: 1, argument }]),
      );
    });
    if (input.having) expression([...prefix, "having"], input.having);
    input.select.forEach(({ name, expression: item }) =>
      expression([...prefix, "select", name], item),
    );
    if (input.aggregates.length || input.distinct || input.groupBy.length)
      barriers.add(
        "Apply visibility before grouping or deduplicating contributions.",
      );
  }

  if (plan.source === "model") model(plan, [], "doc");
  else {
    for (const [alias, sources] of Object.entries(plan.sources)) {
      sources.forEach((source, i) => {
        const prefix = ["sources", alias, i];
        if (source.kind === "model") {
          for (const name of plan.columns[alias] ?? []) {
            if (Object.hasOwn(source.columns, name))
              expression([...prefix, name], source.columns[name], [], alias);
            else if (name === "$id")
              fields.push({
                target: [...prefix, name],
                alias,
                via: [],
                path: ["header", "id"],
                codec: "text-v1",
              });
          }
        } else if (source.kind === "index") {
          validateModelIndex(source.handle);
          model(
            source.handle,
            [...prefix, "indexes", source.handle.name],
            alias,
          );
          for (const [name, component] of Object.entries(source.columns)) {
            const path = [component.part];
            fields.push({
              target: [...prefix, name],
              alias,
              via: [],
              path:
                "name" in component
                  ? [...path, component.name]
                  : "index" in component && component.index !== undefined
                    ? [...path, component.index]
                    : path,
            });
          }
        }
      });
    }
    query(plan.query, ["query"]);
  }
  if (fields.some(({ via }) => via.length))
    barriers.add(
      "Only push expressions to an evaluator with matching versions, null handling and evaluation order.",
    );
  return {
    strategy: plan.source === "model" ? "model" : plan.execution,
    scope: plan.scope,
    access: plan.access ?? {},
    pushdownRequirements: [...barriers],
    fields,
    selectors,
    parameters: Object.keys(plan.parameters ?? {})
      .sort()
      .map((name, position) => ({
        name,
        position,
        field: plan.parameters![name],
      })),
  };
}
