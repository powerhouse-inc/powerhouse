---
title: Migrate an index subgraph
description: Replace defineIndexSubgraph with schema.indexQueries, check the source and caller permissions, replay GraphQL operations, and apply a reviewed package migration.
---

# Migrate an index subgraph

Run `ph migrate --subgraphs --dry-run --json` from the package root to find every use of `defineIndexSubgraph`. The host rejects packages that use the removed helper. For an installed package, get a migrated build from its owner.

## Review the inventory

The command prints one `powerhouse.index-migration` report with `formatVersion: 1`. DevTools offers the same preview on the legacy subgraph notice.

1. Read `fields` in order by source and GraphQL coordinate. Check the effective ID column, drive argument, and table.
2. Read each `missingProof` and the repair in `diagnostics`. A source preview without fixtures can't prove that callers receive the same answers.
3. Check `inventory` for compiled copies, exports, saved queries, workflow requests, and tables. Include callers outside this package in your review.

The command checks the package's index subgraphs and their shared files together. A `--subgraph` selection that includes only part of this set can show a diff but can't apply it. One unverified field blocks the set. You can still select an unrelated legacy class by itself.

## Stage the replacement

Keep candidates outside `subgraphs/`, `document-models/`, and `indexes/`. Write imports relative to the files' final paths.

For example, a list stores one row per `Todo` document with a title. Its producer covers descendants of a drive on `main`. The query filters by document ID, sorts by title and then ID, and limits visible rows to 100.

In the `Todo` version 2 `indexes` callback, declare `byDriveTitle` with `index(doc.state.global.title).access({ scope: "drive", require: "read", traversal: "descendants" })`. Keep the other indexes. Export `TodoV2` from `document-models/todo/index.ts`.

Save the candidate as `migration/lists/index.ts`. Keep the class export in `subgraphs/index.ts`.

```ts
// subgraphs/lists/index.ts
import {
  Subgraph,
  type SchemaBuilder,
  type SubgraphSchemaEntry,
} from "@powerhousedao/reactor-api";
import { ph } from "document-model";
import { TodoV2 } from "../../document-models/todo/index.js";

const Row = ph.object("Row", {
  fields: { id: ph.String({ required: true }), title: ph.String({ required: true }) },
});

export class Lists extends Subgraph {
  static override readonly subgraphName = "lists";

  static override getSchema(
    schema: SchemaBuilder<Lists>,
  ): readonly SubgraphSchemaEntry<Lists>[] {
    return [
      ...schema.indexQueries("todo", {
        typeName: "ListQueries",
        scope: { drive: "driveId" },
        fields: {
          lists: {
            index: TodoV2.indexes.byDriveTitle,
            args: {
              driveId: ph.String({ required: true }),
              limit: ph.Int({ required: true, defaultValue: 25 }),
            },
            type: ph.list(ph.ref(Row, { required: true }), { required: true }),
            list: {
              limit: { argument: "limit", max: 100 },
              map: (hit) => ({ id: hit.documentId, title: hit.key[0] }),
            },
          },
        },
      }),
    ];
  }
}
```

## Map the previous columns

Save this mapping as `migration/indexes.json`. Paths start at the package root. The plan ID names the document type, version, and index.

```json
{
  "formatVersion": 1,
  "subgraphs": [{
    "source": "./subgraphs/lists/index.ts",
    "candidate": "./migration/lists/index.ts",
    "fixtures": "./migration/lists/parity.json",
    "fields": [{
      "coordinate": "ListQueries.lists",
      "plan": ["test/todo", 2, "byDriveTitle"],
      "columns": {
        "document_id": ["header", "id"],
        "title": ["state", "global", "title"]
      }
    }]
  }]
}
```

If the plan or a shared export also needs an edit, add a top-level `changes` array. Each entry names the final `source` and the staged `candidate` file. Preserve every class alias and type export that callers use.

To check the candidate against a release baseline, add `"against": "./migration/baseline.json"` at the top level. Use the latest approved manifest or the registered first-release record. Point `PH_INDEX_RELEASE_HISTORY` to the operator's history file outside the project. The report lists the comparison in `comparison`. Without a baseline, a successful preview verifies the migration only. A managed release still needs a verified baseline.

A mapping can't prove a dynamic SQL statement, a join with unknown contributors, or an order without a stable ID. Rebuild those queries from the source documents. For a folder exception such as `passWhen`, prove which drive owns each folder. A row label can't grant access. Reserve `public: true` for fixed metadata independent of document data.

## Record and replay cases

On the previous release in isolation, record the SDL, each query, its variables, and the full response, including errors. Use synthetic documents and callers. Keep credentials and production data out of the fixtures.

For example, save this case in `migration/lists/parity.json`. The `producers` entry records facts to check against the previous table writer.

```json
{
  "formatVersion": 1,
  "sdl": "type Row { id: String!, title: String! } type ListQueries { lists(driveId: String!, limit: Int! = 25): [Row!]! } type Query { todo: ListQueries! }",
  "producers": {
    "lists": {
      "namespace": "lists-{drive}", "documentType": "test/todo", "version": 2,
      "branch": "main", "traversal": "descendants", "collation": "utf8",
      "nulls": "skip", "identity": "document"
    }
  },
  "cases": [{
    "operation": "query Lists($drive: String!, $first: Int) { todo { lists(driveId: $drive, limit: $first) { id title } } }",
    "variables": { "drive": "drive", "first": 1 },
    "caller": { "id": "reader" },
    "sources": {
      "documents": [{
        "header": { "id": "a", "branch": "main", "documentType": "test/todo" },
        "state": { "document": { "version": 2 }, "global": { "title": "B" } }
      }],
      "membership": [{ "driveId": "drive", "documentId": "a", "direct": false }],
      "policy": { "reader": { "drives": ["drive"], "documents": ["a"] } }
    },
    "response": { "data": { "todo": { "lists": [{ "id": "a", "title": "B" }] } } }
  }]
}
```

Record at least one visible result per field. Cover each saved operation and workflow request. Include a hidden earlier row, tied titles, omitted and null limits, and denied drives. If a message or error path changes, replay fails. Review that contract with callers before you switch releases.

For a stricter denial, add `stricterDenial` with a `reason` and the reviewed `response` containing `INDEX_DENIED` and no data. Keep the previous `response` on the case. A reviewed denial can't excuse a different limit error.

## Apply the reviewed plan

```sh
ph migrate --subgraphs --dry-run --json --index-mappings ./migration/indexes.json
```

Review the candidate SDL, differences by coordinate, operation results, and file diff. Require `status: "ready"` and `"passed"` for both `parity.schema` and `parity.operations`. Set `planDigest` to the digest from that report.

```sh
ph migrate --subgraphs --json --index-mappings ./migration/indexes.json --expect-plan "$planDigest"
```

- Exit 0 with `applied` means the command wrote the verified files. Run it again and expect `unchanged` with `parity: null`.
- Exit 1 with `blocked` leaves the unit unchanged. For a missing or stale digest, review a new preview. For `PH-INDEX-MIGRATION-REQUIRED`, follow the field's repair.
- Exit 2 means the command failed. Check the report or standard error. For an interrupted write, use the same approved digest to recover it.

Run `ph model check` and the project's tests. Compare the new build against its release baseline. Before switching traffic, check the host's field permissions and replay the cases after backfill. To roll back, restore the previous host and package together.
