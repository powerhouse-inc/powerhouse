import type {
  LegacyIndexField,
  LegacyIndexSource,
} from "@powerhousedao/codegen";
import {
  indexId,
  validateModelIndex,
  verifyIndexDigest,
  type IndexHandle,
  type SubgraphIndexBinding,
} from "document-model";
import { isDeepStrictEqual } from "node:util";
import type { Review } from "./files.js";
import {
  block,
  fieldReport,
  type Field,
  type MigrationReport,
} from "./report.js";

const mappingRepair =
  "Declare a drive-scoped plan and bind the field with schema.indexQueries. Supply its plan ID and source columns with --index-mappings.";
const fixtureRepair =
  "Record the previous canonical SDL and synthetic caller operations on the prior release, then supply the fixtures file with --index-mappings.";

function projectsSameRow(
  entry: LegacyIndexField,
  projection: Readonly<Record<string, readonly unknown[]>>,
) {
  const query = entry.query;
  if (query.kind !== "list") return false;
  const selected = Object.entries(query.select);
  return (
    selected.length === Object.keys(projection).length &&
    selected.every(([name, column]) => {
      const path =
        column === entry.column
          ? ["documentId"]
          : ["key", query.order.findIndex((item) => item.column === column)];
      return isDeepStrictEqual(projection[name], path);
    })
  );
}

function checkProducer(
  report: MigrationReport,
  field: Field,
  entry: LegacyIndexField,
  review: Review,
) {
  if (entry.query.kind !== "list") return;
  const producer = review.fixtures?.producers?.[entry.query.table];
  if (!producer) {
    block(
      report,
      field,
      ["source", "identity", "scope", "order"],
      "The previous table writer has no recorded source proof.",
      "Record fixtures.producers." +
        entry.query.table +
        " with source family, version, branch, namespace, traversal, identity and sort rules.",
    );
    return;
  }
  if (
    producer.branch !== "main" ||
    !["direct", "descendants"].includes(producer.traversal)
  ) {
    block(
      report,
      field,
      ["scope"],
      "The previous branch or traversal is unsupported.",
      "Bind a verified main-branch source with direct or descendant drive membership.",
      true,
    );
  }
  if (producer.collation !== "utf8" || producer.nulls !== "skip") {
    block(
      report,
      field,
      ["order"],
      "The previous collation or null placement differs from the index order.",
      "Preserve the previous order with a verified codec and null rule. This list requires UTF-8 byte order and skipped nulls.",
      true,
    );
  }
  if (producer.identity !== "document") {
    block(
      report,
      field,
      ["identity"],
      "The table does not prove one row per document.",
      "Use a plan with a stable identity for each contribution, or rebuild one row per source document.",
      true,
    );
  }
}

export function inspectFields(
  report: MigrationReport,
  source: LegacyIndexSource,
  review?: Review,
  selected = true,
) {
  const entries = source.fields.length ? source.fields : [undefined];
  for (const entry of entries) {
    const mapping = review?.mapping.fields.find(
      (mapped) => mapped.coordinate === entry?.coordinate,
    );
    const field = fieldReport(source, entry, mapping);
    report.fields.push(field);
    if (!selected)
      block(
        report,
        field,
        ["selection"],
        "The selection omits part of this package's index migration.",
        "Run ph migrate --subgraphs --dry-run --json from the package root.",
      );
    if (source.refusal || !entry) {
      block(
        report,
        field,
        ["source"],
        source.refusal ?? "No verifiable query fields.",
        mappingRepair,
        true,
      );
    }
    if (entry?.rows === "public") {
      if (
        entry.query.kind !== "constant" ||
        (mapping &&
          (!("public" in mapping) || mapping.constant !== entry.query.constant))
      ) {
        block(
          report,
          field,
          ["visibility"],
          "A public label cannot prove independence from document data.",
          'For fixed metadata use version: { public: true, constant: "1" }. Use an authorized plan for other data.',
          true,
        );
      }
    } else if (entry) {
      if (
        mapping &&
        "variants" in mapping &&
        mapping.variants?.length &&
        !entry.passWhen
      ) {
        block(
          report,
          field,
          ["structure"],
          "The previous field has no verified structural variants.",
          "Map one document source per list row and remove unrelated variant declarations.",
          true,
        );
      }
      if (entry.passWhen)
        block(
          report,
          field,
          ["structure"],
          "A passWhen marker cannot establish container ownership.",
          'Replace it with a verified from({ kind: "drive-folder", version: 1 }) source and account for every arm.',
        );
      if (!entry.column || !entry.declaredColumn || !entry.rows) {
        block(
          report,
          field,
          ["identity"],
          "The document column or row shape is unknown.",
          'Map the effective document column to ["header", "id"].',
          true,
        );
      }
      if (!entry.drive || !source.namespace) {
        block(
          report,
          field,
          ["scope"],
          "The handler does not prove its drive namespace.",
          'Use scope: { drive: "driveId" } and record the producer namespace and traversal.',
        );
      }
      if (entry.query.kind === "unknown") {
        block(
          report,
          field,
          ["source", "order", "bounds"],
          entry.query.reason,
          mappingRepair,
          entry.query.refused,
        );
      } else if (entry.query.kind !== "list" || entry.rows !== "document") {
        block(
          report,
          field,
          ["visibility"],
          "The handler cannot prove authorization before aggregation.",
          "Rebuild the derived field from checked contributions and authorize each input.",
          true,
        );
      } else {
        if (review?.fixtures) checkProducer(report, field, entry, review);
        const tie = entry.query.order.at(-1);
        if (
          !tie ||
          tie.column !== entry.column ||
          tie.direction !== "asc" ||
          new Set(entry.query.order.map((item) => item.column)).size !==
            entry.query.order.length
        ) {
          block(
            report,
            field,
            ["order"],
            "The list lacks a stable ascending document identity tie-breaker.",
            'Verify UTF-8 ordering and end the original order with .orderBy("document_id").',
            true,
          );
        }
      }
    }
    if (
      !review ||
      (!mapping && !field.binding) ||
      (entry?.rows !== "public" && !field.plan)
    ) {
      block(
        report,
        field,
        ["mapping"],
        `No reviewed binding for ${field.coordinate}.`,
        mappingRepair,
      );
    }
    if (!review?.fixtures?.cases.length) {
      block(
        report,
        field,
        review?.fixtures ? ["operations"] : ["schema", "operations"],
        "Schema and operation parity are required.",
        fixtureRepair,
      );
    }
  }
}

function sourceProof(
  report: MigrationReport,
  field: Field,
  entry: LegacyIndexField,
  review: Review,
  handle: IndexHandle,
  namespace: string | undefined,
) {
  if (entry.query.kind !== "list" || !entry.column) return;
  const query = entry.query;
  const producer = review.fixtures?.producers?.[query.table];
  if (
    !producer ||
    producer.namespace !== namespace ||
    producer.documentType !== handle.documentType ||
    producer.version !== handle.version ||
    producer.traversal !== handle.access?.traversal
  ) {
    block(
      report,
      field,
      ["source", "scope", "order"],
      `The producer of ${query.table} does not establish this plan's type, version, namespace, traversal and ordering.`,
      "Record the source producer in fixtures.producers with document identity, branch main, UTF-8 collation and skipped null keys.",
    );
  }
  if (!isDeepStrictEqual(field.columns[entry.column], ["header", "id"])) {
    block(
      report,
      field,
      ["identity"],
      `The effective column ${entry.column} does not name the source document.`,
      'Map the document column to ["header", "id"].',
    );
  }
  if (
    handle.source !== "model" ||
    handle.mode !== "document" ||
    handle.kind !== "ordered"
  ) {
    block(
      report,
      field,
      ["source"],
      "A one-row-per-document query needs a document plan.",
      "Use a model index over the selected source fields.",
      true,
    );
    return;
  }
  validateModelIndex(handle);
  const keys = handle.expressions;
  if (
    !keys ||
    handle.where ||
    handle.selector ||
    handle.match ||
    handle.each ||
    handle.values ||
    !Object.values(query.select).every((column) =>
      query.order.some((part) => part.column === column),
    ) ||
    !Object.keys(field.columns).every((column) =>
      query.order.some((part) => part.column === column),
    ) ||
    keys.some(
      (expression, index) =>
        expression.kind !== "reference" ||
        expression.alias !== "doc" ||
        !isDeepStrictEqual(
          expression.path,
          field.columns[query.order[index]?.column],
        ),
    )
  ) {
    block(
      report,
      field,
      ["source", "mapping"],
      "The plan does not project the reviewed source columns in key order.",
      "Map every selected and ordered column to its declared path. Use direct keys and the document ID.",
      true,
    );
  }
  if (
    query.order.length !== handle.key.length + 1 ||
    handle.key.some(
      (key, i) =>
        key.direction !== query.order[i]?.direction ||
        key.nulls !== "skip" ||
        key.codec !== "text-v1",
    )
  ) {
    block(
      report,
      field,
      ["order"],
      "Key direction, null handling, collation or the identity tie differs.",
      "Use the previous UTF-8 sort, skip null keys and keep ascending document ID as the final tie.",
      true,
    );
  }
}

export function checkBinding(
  report: MigrationReport,
  field: Field,
  entry: LegacyIndexField,
  source: LegacyIndexSource,
  review: Review,
  binding: SubgraphIndexBinding | undefined,
  installed: ReadonlyMap<string, IndexHandle>,
) {
  const definition = binding?.definition;
  if (field.binding) {
    if (
      definition?.role !== "constant" ||
      definition.constant !== field.binding.constant
    ) {
      block(
        report,
        field,
        ["visibility", "mapping"],
        "Public metadata must keep its literal value.",
        "Use a public constant with the same value.",
        true,
      );
    }
    return;
  }
  const handle = binding?.handle;
  if (!handle || definition?.role !== "data" || !definition.list) {
    block(
      report,
      field,
      ["mapping"],
      "No checked list binding for this field.",
      mappingRepair,
      true,
    );
    return;
  }
  if (!projectsSameRow(entry, definition.list.projection)) {
    block(
      report,
      field,
      ["mapping"],
      "The list mapper does not directly preserve the selected row.",
      "Return every selected column unchanged, for example hit => ({ id: hit.documentId, title: hit.key[0] }).",
      true,
    );
  }
  const mapped = field.plan && installed.get(JSON.stringify(field.plan));
  if (
    !mapped ||
    mapped.planDigest !== handle.planDigest ||
    !verifyIndexDigest(handle) ||
    handle.planDigest !== definition.planDigest ||
    !isDeepStrictEqual(indexId(mapped), field.plan)
  ) {
    block(
      report,
      field,
      ["source"],
      "The plan is missing, stale or different from the package declaration.",
      "Export the reviewed handle from the package and bind that exact handle.",
      true,
    );
    return;
  }
  if (
    handle.access?.scope !== "drive" ||
    handle.access.require !== "read" ||
    definition.scope.driveId !== entry.drive ||
    Object.keys(definition.scope).length !== 1 ||
    Object.keys(definition.arguments).length !== 0
  ) {
    block(
      report,
      field,
      ["scope"],
      "The candidate does not bind the same drive argument.",
      mappingRepair,
      true,
    );
  }
  const limit = definition.list.limit;
  if (
    entry.query.kind !== "list" ||
    !("argument" in limit) ||
    limit.max !== entry.query.limit.max ||
    limit.argument !== entry.query.limit.argument ||
    limit.null !== undefined ||
    limit.omitted !== undefined
  ) {
    block(
      report,
      field,
      ["bounds"],
      "The limit or its omission and null rules have changed.",
      'Keep the original argument and bound, for example list: { limit: { argument: "limit", max: 100 }, map }.',
      true,
    );
  }
  sourceProof(report, field, entry, review, handle, source.namespace);
}
