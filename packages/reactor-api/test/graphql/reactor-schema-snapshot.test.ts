import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildASTSchema,
  buildSchema,
  GraphQLInputObjectType,
  type GraphQLObjectType,
  lexicographicSortSchema,
  parse,
  printSchema,
  visit,
  type GraphQLSchema,
} from "graphql";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));

/** The reactor subgraph's SDL as it is served. */
const SOURCE = readFileSync(
  join(here, "../../src/graphql/reactor/schema.graphql"),
  "utf8",
);
const schema = buildSchema(SOURCE);

/**
 * The SDL before the read/write split, with the `undoRedoTargets` query,
 * sorted. The only change the split may
 * make to the wire is {@link CONSISTENCY_FIELDS} taking a `consistency`
 * argument and the two input types it needs.
 */
const BASELINE = readFileSync(join(here, "reactor-schema.baseline.graphql"), {
  encoding: "utf8",
});

const CONSISTENCY_FIELDS = [
  "document",
  "documentIncomingRelationshipEdges",
  "documentIncomingRelationships",
  "documentOutgoingRelationshipEdges",
  "documentOutgoingRelationships",
  "findDocuments",
];

const ADDED_TYPES = [
  "ConsistencyCoordinateInput",
  "ConsistencyTokenInput",
  "ReactorIndexId",
  "ReactorIndexProbe",
  "ReactorIndexRequest",
];
const INDEX_FIELDS = new Set([
  "ConsistencyToken.indexBarrier",
  "Query.inspectIndexes",
  "Query.explainIndex",
  "Query.queryIndex",
  "Mutation.createDocumentWithBarrier",
  "Mutation.deleteDocumentWithBarrier",
  "Mutation.combineIndexBarriers",
  "Subscription.subscribeIndex",
]);

/** The drive node queries, added after the split, and the types they return. */
const NODE_QUERY_FIELDS = ["driveDescendants", "driveNode", "driveNodes"];

const NODE_QUERY_TYPES = [
  "DriveFileNode",
  "DriveFolderNode",
  "DriveNode",
  "DriveNodeKind",
  "DriveNodePage",
];

/** The delete mutations' signed-delete arguments, added with F3e. */
const SIGNED_DELETE_ARGS: Record<string, string> = {
  deleteDocument: "signedDelete",
  deleteDocuments: "signedDeletes",
};

/**
 * The operator's remote-drive fields and the rows they return, added for
 * outgoing sync, with the sync session's approval.
 */
const REMOTE_DRIVE_QUERIES = ["remotes", "syncSessionStatus"];
const REMOTE_DRIVE_MUTATIONS = [
  "addRemoteDrive",
  "publishDrive",
  "removeRemoteDrive",
  "syncSessionApproval",
];
const REMOTE_DRIVE_TYPES = ["Remote", "SyncSession"];

/** The schema with exactly the allowed additions taken out again. */
function withoutTheAddition(source: string): GraphQLSchema {
  let parent = "";
  let inQuery = false;
  let inMutation = false;
  const stripped = visit(parse(source), {
    InputObjectTypeDefinition: (node) =>
      ADDED_TYPES.includes(node.name.value) ? null : undefined,
    EnumTypeDefinition: (node) =>
      NODE_QUERY_TYPES.includes(node.name.value) ? null : undefined,
    UnionTypeDefinition: (node) =>
      NODE_QUERY_TYPES.includes(node.name.value) ? null : undefined,
    ObjectTypeDefinition: {
      enter: (node) => {
        if (
          [
            "ReactorIndexPage",
            "ReactorIndexUpdate",
            "ReactorCreateReceipt",
            "ReactorWriteBarrier",
          ].includes(node.name.value)
        )
          return null;
        if (NODE_QUERY_TYPES.includes(node.name.value)) return null;
        if (REMOTE_DRIVE_TYPES.includes(node.name.value)) return null;
        parent = node.name.value;
        inQuery = node.name.value === "Query";
        inMutation = node.name.value === "Mutation";
      },
      leave: () => {
        parent = "";
        inQuery = false;
        inMutation = false;
      },
    },
    FieldDefinition: (node) => {
      if (INDEX_FIELDS.has(parent + "." + node.name.value)) return null;
      if (inQuery && NODE_QUERY_FIELDS.includes(node.name.value)) {
        return null;
      }
      if (inQuery && REMOTE_DRIVE_QUERIES.includes(node.name.value)) {
        return null;
      }
      if (inMutation && REMOTE_DRIVE_MUTATIONS.includes(node.name.value)) {
        return null;
      }
      const signedDelete = SIGNED_DELETE_ARGS[node.name.value];
      if (inMutation && signedDelete) {
        return {
          ...node,
          arguments: node.arguments?.filter(
            (arg) => arg.name.value !== signedDelete,
          ),
        };
      }
      if (!inQuery || !CONSISTENCY_FIELDS.includes(node.name.value)) {
        return undefined;
      }
      return {
        ...node,
        arguments: node.arguments?.filter(
          (arg) => arg.name.value !== "consistency",
        ),
      };
    },
  });
  return buildASTSchema(stripped);
}

/** Field name to printed type, for comparing an input with an output type. */
function fieldTypes(
  type: GraphQLObjectType | GraphQLInputObjectType,
): Record<string, string> {
  return Object.fromEntries(
    Object.values(type.getFields()).map((field) => [
      field.name,
      String(field.type),
    ]),
  );
}

describe("reactor schema", () => {
  it("is the baseline plus consistency, drive nodes, signed deletes, remote drives and managed indexes", () => {
    // Both sides printed the same way, so a formatter touching the baseline
    // file changes nothing.
    expect(
      printSchema(lexicographicSortSchema(withoutTheAddition(SOURCE))),
    ).toBe(printSchema(lexicographicSortSchema(buildSchema(BASELINE))));
  });

  it("takes an optional consistency token on exactly the six reads", () => {
    const query = schema.getQueryType()!;
    const taking = Object.values(query.getFields())
      .filter((field) => field.args.some((arg) => arg.name === "consistency"))
      .map((field) => field.name)
      .sort();
    expect(taking).toEqual(CONSISTENCY_FIELDS);
    for (const name of CONSISTENCY_FIELDS) {
      const arg = query
        .getFields()
        [name].args.find((candidate) => candidate.name === "consistency");
      expect(String(arg?.type), name).toBe("ConsistencyTokenInput");
    }
  });

  it("takes the caller's signed delete, optional, on the two delete mutations", () => {
    const mutation = schema.getMutationType()!;
    for (const [name, argument] of Object.entries(SIGNED_DELETE_ARGS)) {
      const arg = mutation
        .getFields()
        [name].args.find((candidate) => candidate.name === argument);
      expect(String(arg?.type), name).toBe(
        name === "deleteDocument" ? "ActionInput" : "[ActionInput!]",
      );
    }
  });

  it("keeps v1 document inputs while returning an optional index proof on jobs", () => {
    const token = schema.getType("ConsistencyTokenInput");
    const coordinate = schema.getType("ConsistencyCoordinateInput");
    expect(token).toBeInstanceOf(GraphQLInputObjectType);
    expect(coordinate).toBeInstanceOf(GraphQLInputObjectType);

    const { indexBarrier, ...positions } = fieldTypes(
      schema.getType("ConsistencyToken") as GraphQLObjectType,
    );
    expect(indexBarrier).toBe("String");
    expect(fieldTypes(token as GraphQLInputObjectType)).toEqual({
      ...positions,
      coordinates: "[ConsistencyCoordinateInput!]!",
    });
    expect(fieldTypes(coordinate as GraphQLInputObjectType)).toEqual(
      fieldTypes(schema.getType("ConsistencyCoordinate") as GraphQLObjectType),
    );
  });
});
