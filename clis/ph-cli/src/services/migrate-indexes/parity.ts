import {
  sortedSchemaText,
  type IndexMigrationFixtures,
  type LegacyIndexField,
  type LegacyIndexSource,
} from "@powerhousedao/codegen";
import {
  buildSchema,
  defaultFieldResolver,
  execute,
  getOperationAST,
  Kind,
  OperationTypeNode,
  parse,
  print,
  validate,
  type DocumentNode,
  type GraphQLSchema,
} from "graphql";
import { isDeepStrictEqual } from "node:util";
import type {
  Field,
  MigrationReport,
  Parity,
  SchemaComparison,
} from "./report.js";
import { block } from "./report.js";

export type Fixture = IndexMigrationFixtures["cases"][number];

function byCoordinate(sdl: string) {
  const coordinates = new Map<string, string>();
  for (const def of parse(sdl).definitions) {
    if (!("name" in def) || !def.name) continue;
    const name = def.name.value;
    if ("fields" in def) {
      for (const field of def.fields ?? [])
        coordinates.set(name + "." + field.name.value, print(field));
      coordinates.set(name, print({ ...def, fields: [] }));
    } else if (def.kind === Kind.ENUM_TYPE_DEFINITION) {
      for (const value of def.values ?? [])
        coordinates.set(name + "." + value.name.value, print(value));
      coordinates.set(name, print({ ...def, values: [] }));
    } else coordinates.set(name, print(def));
  }
  return coordinates;
}

export function schemaComparison(
  source: string,
  previous: string,
  candidate: string,
): SchemaComparison {
  const old = byCoordinate(previous);
  const next = byCoordinate(candidate);
  const diff = [...new Set([...old.keys(), ...next.keys()])]
    .sort()
    .filter((key) => old.get(key) !== next.get(key))
    .map((coordinate) => ({
      coordinate,
      previous: old.get(coordinate) ?? null,
      candidate: next.get(coordinate) ?? null,
    }));
  return { source, previous, candidate, diff };
}

export function compareSchema(
  report: MigrationReport,
  parity: Parity,
  source: LegacyIndexSource,
  fixtures: IndexMigrationFixtures,
  candidate: DocumentNode,
) {
  const previous = sortedSchemaText(parse(fixtures.sdl));
  const comparison = schemaComparison(
    source.source,
    previous,
    sortedSchemaText(candidate),
  );
  parity.schemas.push(comparison);
  if (previous === comparison.candidate && previous === source.sdl) return;
  parity.schema = "failed";
  for (const field of report.fields.filter(
    (field) => field.source === source.source,
  )) {
    block(
      report,
      field,
      ["schema"],
      previous !== source.sdl
        ? "The fixture schema differs from the previous source."
        : "The candidate changes the public GraphQL schema.",
      "Keep the previous names, arguments, defaults, nullability and result types. Review parity.schemas[].diff.",
    );
  }
}

function readPath(document: unknown, path: readonly string[] | null) {
  let value = document;
  if (!path) throw new Error("Missing source column.");
  for (const segment of path) {
    if (value === null) return null;
    if (typeof value !== "object" || !Object.hasOwn(value, segment))
      throw new Error("Unknown source path.");
    value = (value as Record<string, unknown>)[segment];
  }
  if (typeof value !== "string" && value !== null)
    throw new Error("Invalid text column.");
  return value;
}

function previousRows(
  entry: LegacyIndexField,
  field: Field,
  fixtures: IndexMigrationFixtures,
  fixture: Fixture,
  args: Record<string, unknown>,
) {
  const query = entry.query;
  if (query.kind === "constant") return query.constant;
  if (query.kind !== "list" || !entry.drive)
    throw new Error("Unknown handler.");
  const limit = args[query.limit.argument];
  if (typeof limit !== "number" || limit < 1 || limit > query.limit.max)
    throw new Error(query.limit.error);
  const producer = fixtures.producers?.[query.table];
  const { documents, membership, policy } = fixture.sources;
  const caller = policy[fixture.caller.id];
  const drive = args[entry.drive];
  if (
    !producer ||
    !Object.hasOwn(policy, fixture.caller.id) ||
    typeof drive !== "string"
  )
    throw new Error("Missing producer or caller.");
  if (!caller.drives.includes(drive)) return [];
  const members = new Set(
    membership
      .filter(
        (edge) =>
          edge.driveId === drive &&
          (edge.direct || producer.traversal === "descendants"),
      )
      .map((edge) => edge.documentId),
  );
  const rows: Map<string, string>[] = [];
  for (const document of documents) {
    const { id, documentType, branch } = document.header;
    if (
      !members.has(id) ||
      !caller.documents.includes(id) ||
      documentType !== producer.documentType ||
      document.state.document.version !== producer.version ||
      branch !== producer.branch
    )
      continue;
    const row = new Map<string, string>();
    for (const { column } of query.order) {
      const value = readPath(document, field.columns[column]);
      if (value === null) break;
      row.set(column, value);
    }
    if (row.size === query.order.length) rows.push(row);
  }
  rows.sort((a, b) => {
    for (const { column, direction } of query.order) {
      const order = Buffer.compare(
        Buffer.from(a.get(column)!),
        Buffer.from(b.get(column)!),
      );
      if (order !== 0) return direction === "asc" ? order : -order;
    }
    return 0;
  });
  return rows
    .slice(0, limit)
    .map((row) =>
      Object.fromEntries(
        Object.entries(query.select).map(([name, column]) => [
          name,
          row.get(column),
        ]),
      ),
    );
}

function sameResponse(actual: unknown, expected: unknown) {
  return isDeepStrictEqual(
    JSON.parse(JSON.stringify(actual)),
    JSON.parse(JSON.stringify(expected)),
  );
}

async function checkPrevious(
  schema: GraphQLSchema,
  source: LegacyIndexSource,
  fields: readonly Field[],
  fixtures: IndexMigrationFixtures,
  fixture: Fixture,
  exercised: Set<string>,
) {
  const document = parse(fixture.operation);
  const operation = getOperationAST(document);
  if (
    operation?.operation !== OperationTypeNode.QUERY ||
    (fixture.operationName &&
      fixture.operationName !== operation.name?.value) ||
    validate(schema, document).length
  )
    return "Use one valid query from the previous schema.";
  const result = await execute({
    schema,
    document,
    variableValues: fixture.variables,
    rootValue: {},
    fieldResolver(
      parent: unknown,
      args: Record<string, unknown>,
      context: unknown,
      info,
    ) {
      if (info.parentType === schema.getQueryType()) return {};
      const coordinate = info.parentType.name + "." + info.fieldName;
      const entry = source.fields.find(
        (item) => item.coordinate === coordinate,
      );
      const field = fields.find((item) => item.coordinate === coordinate);
      if (!entry || !field)
        return defaultFieldResolver(parent, args, context, info);
      const output = previousRows(entry, field, fixtures, fixture, args);
      if (!Array.isArray(output) || output.length) exercised.add(coordinate);
      return output;
    },
  });
  if (!sameResponse(result, fixture.response))
    return "Previous response disagrees with the declared source and policy fixtures.";
  const stricter = fixture.stricterDenial?.response;
  if (
    stricter &&
    (stricter.data != null ||
      !stricter.errors?.length ||
      stricter.errors.some(
        (error) =>
          (error.extensions as { code?: unknown } | undefined)?.code !==
          "INDEX_DENIED",
      ))
  ) {
    return "A reviewed stricter denial must return INDEX_DENIED without disclosing data.";
  }
  return undefined;
}

export async function compareOperations(
  report: MigrationReport,
  parity: Parity,
  source: LegacyIndexSource,
  fixtures: IndexMigrationFixtures,
  replay: (fixture: Fixture) => Promise<unknown>,
) {
  const schema = buildSchema(fixtures.sdl);
  const fields = report.fields.filter(
    (field) => field.source === source.source,
  );
  const exercised = new Set<string>();
  for (const [index, fixture] of fixtures.cases.entries()) {
    let reason: string | undefined;
    try {
      reason = await checkPrevious(
        schema,
        source,
        fields,
        fixtures,
        fixture,
        exercised,
      );
    } catch {
      reason = "The previous query or fixture is invalid.";
    }
    if (!reason) {
      const actual = await replay(fixture);
      if (
        !sameResponse(
          actual,
          fixture.stricterDenial?.response ?? fixture.response,
        )
      ) {
        reason =
          "Staged execution differs from the recorded response, order, errors or paths.";
      }
    }
    parity.cases.push({
      source: source.source,
      index,
      status: reason ? "failed" : "passed",
      ...(reason && { reason }),
      ...(fixture.stricterDenial && {
        reviewedDenial: fixture.stricterDenial.reason,
      }),
    });
    if (reason) {
      parity.operations = "failed";
      for (const field of fields)
        block(
          report,
          field,
          ["operations"],
          "Case " + (index + 1) + ". " + reason,
          "Compare this operation on the prior release. Preserve permitted behavior and record any stricter denial separately.",
        );
    }
  }
  for (const field of fields) {
    if (exercised.has(field.coordinate)) continue;
    if (parity.operations !== "failed") parity.operations = "unverified";
    block(
      report,
      field,
      ["operations"],
      "No previous operation exercised a permitted result for this field.",
      "Add a synthetic caller case for " +
        field.coordinate +
        " with a visible result and its previous response.",
    );
  }
}
