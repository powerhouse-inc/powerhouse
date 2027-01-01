import type { LegacyIndexSource } from "@powerhousedao/codegen";
import {
  buildSchema,
  Kind,
  OperationTypeNode,
  parse,
  print,
  separateOperations,
  visit,
} from "graphql";
import { isDeepStrictEqual } from "node:util";
import { ts } from "ts-morph";
import type { Files, Review } from "./files.js";
import { block, type MigrationReport } from "./report.js";

type Consumer = {
  query?: string;
  subgraph?: string;
  variables?: unknown;
  workflow?: boolean;
  unresolved?: boolean;
};

function workflowVariables(value: unknown): unknown {
  if (value === undefined || value === null || value === "") return {};
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

function jsonRequests(input: unknown, found: Consumer[]) {
  if (!input || typeof input !== "object") return;
  if ("query" in input && typeof input.query === "string") {
    const subgraph =
      "subgraph" in input && typeof input.subgraph === "string"
        ? input.subgraph
        : undefined;
    found.push({
      query: input.query,
      subgraph,
      workflow: subgraph !== undefined,
      ...(subgraph !== undefined
        ? {
            variables: workflowVariables(
              "variables" in input ? input.variables : undefined,
            ),
          }
        : "variables" in input && { variables: input.variables }),
    });
  }
  for (const value of Object.values(input)) jsonRequests(value, found);
}

function requests(path: string, text: string, roots: ReadonlySet<string>) {
  const found: Consumer[] = [];
  if (/\.(?:graphql|gql)$/.test(path))
    return [{ query: text } satisfies Consumer];
  if (path.endsWith(".json") && text.includes('"query"')) {
    try {
      jsonRequests(JSON.parse(text), found);
    } catch {
      return found;
    }
  }
  if (
    !/\.[cm]?[jt]sx?$/.test(path) ||
    (!/(?:query|gql|graphql)/.test(text) &&
      ![...roots].some((root) => text.includes(root)))
  )
    return found;
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const bindings = new Map<string, ts.Expression>();
  const value = (node: ts.Node | undefined) =>
    node && ts.isIdentifier(node) ? bindings.get(node.text) : node;
  const string = (node: ts.Node | undefined) => {
    const expression = value(node);
    return expression && ts.isStringLiteralLike(expression)
      ? expression.text
      : undefined;
  };
  const inspect = (node: ts.Node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      ts.isVariableDeclarationList(node.parent) &&
      node.parent.flags & ts.NodeFlags.Const
    )
      bindings.set(node.name.text, node.initializer);
    if (
      ts.isTaggedTemplateExpression(node) &&
      /(?:^|\.)(?:gql|graphql)$/.test(node.tag.getText())
    ) {
      const query = string(node.template);
      found.push({
        query: query ?? node.template.getText(),
        unresolved: !query,
      });
      return;
    } else if (
      ts.isCallExpression(node) &&
      /(?:^|\.)reactor\s*\.\s*query$/.test(node.expression.getText())
    ) {
      const arg = value(node.arguments.at(0));
      const record = new Map<string, ts.Expression>();
      let unresolved = false;
      if (arg && ts.isObjectLiteralExpression(arg)) {
        for (const property of arg.properties) {
          if (
            ts.isPropertyAssignment(property) &&
            !ts.isComputedPropertyName(property.name)
          ) {
            record.set(
              property.name.getText().replace(/['"]/g, ""),
              property.initializer,
            );
          } else if (ts.isShorthandPropertyAssignment(property)) {
            record.set(property.name.text, property.name);
          } else unresolved = true;
        }
      }
      const variables = value(record.get("variables"));
      let data: unknown;
      if (variables && ts.isObjectLiteralExpression(variables)) {
        const parsed = ts.parseConfigFileTextToJson(
          "variables.json",
          variables.getText(),
        );
        if (parsed.error) unresolved = true;
        else data = parsed.config;
      } else if (variables && ts.isStringLiteralLike(variables))
        data = variables.text;
      else if (
        record.has("variables") &&
        variables?.kind !== ts.SyntaxKind.NullKeyword
      )
        unresolved = true;
      found.push({
        subgraph: string(record.get("subgraph")),
        query: string(record.get("query")),
        variables: workflowVariables(data),
        workflow: true,
        unresolved,
      });
      return;
    } else if (
      ts.isStringLiteralLike(node) &&
      /^\s*(?:#[^\r\n]*[\r\n]\s*)*(?:query\b|fragment\b|\{)/.test(node.text)
    ) {
      found.push({ query: node.text });
    }
    ts.forEachChild(node, inspect);
  };
  inspect(source);
  return found;
}

function queries(text: string | undefined, roots: ReadonlySet<string>) {
  if (!text) return;
  try {
    return Object.values(separateOperations(parse(text)))
      .filter((document) => {
        const used = new Set<string>();
        visit(document, {
          Field(node) {
            if (roots.has(node.name.value)) used.add(node.name.value);
            return false;
          },
          OperationDefinition(node) {
            if (node.operation !== OperationTypeNode.QUERY) return false;
          },
        });
        return (
          used.size > 0 &&
          document.definitions.some(
            (item) => item.kind === Kind.OPERATION_DEFINITION,
          )
        );
      })
      .map(print);
  } catch {
    return undefined;
  }
}

export function checkConsumers(
  report: MigrationReport,
  files: Files,
  source: LegacyIndexSource,
  review: Review | undefined,
  excluded: ReadonlySet<string>,
) {
  if (!source.sdl) return;
  const roots = new Set(
    Object.keys(buildSchema(source.sdl).getQueryType()?.getFields() ?? {}),
  );
  const cases =
    review?.fixtures?.cases.map((fixture) => ({
      queries: queries(fixture.operation, roots),
      variables: fixture.variables,
    })) ?? [];
  for (const [path, text] of files) {
    if (excluded.has("./" + path) || /^(?:dist|build)\//.test(path)) continue;
    const consumers: Consumer[] = requests(path, text, roots);
    for (const item of consumers) {
      if (item.subgraph && item.subgraph !== source.name) continue;
      const operations = queries(item.query, roots);
      const unresolved =
        item.unresolved || (!operations && /\.(?:graphql|gql)$/.test(path));
      if (
        !item.workflow &&
        !operations?.length &&
        !(unresolved && [...roots].some((root) => item.query?.includes(root)))
      )
        continue;
      const inventory = item.workflow
        ? report.inventory.workflows
        : report.inventory.operations;
      if (!inventory.includes("./" + path)) inventory.push("./" + path);
      if (
        !review?.fixtures ||
        (!unresolved &&
          operations?.length &&
          operations.every((operation) =>
            cases.some(
              (record) =>
                record.queries?.includes(operation) &&
                (item.variables === undefined ||
                  isDeepStrictEqual(item.variables, record.variables)),
            ),
          ))
      )
        continue;
      const field = report.fields.find(
        (entry) => entry.source === source.source,
      );
      if (field)
        block(
          report,
          field,
          ["operations"],
          "No reviewed operation covers ./" + path + ".",
          "Record the existing GraphQL operation and workflow variables with a synthetic caller on the prior release.",
        );
    }
  }
}
